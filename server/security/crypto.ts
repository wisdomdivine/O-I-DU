// Copyright (c) 2026 Wisdom (@wisdomdivine)
// SPDX-License-Identifier: AGPL-3.0-only

import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

const KEYCHAIN_SERVICE = "com.oidu.vault";
const KEYCHAIN_ACCOUNT = "master";

export const DATA_DIR = path.join(os.homedir(), ".oidu");
const FALLBACK_KEY_PATH = path.join(DATA_DIR, "master.key");
const DPAPI_KEY_PATH = path.join(DATA_DIR, "master.dpapi");

export type KeyStorageBackend = "keychain" | "dpapi" | "keyfile";

let cachedMasterKey: Buffer | null = null;
let cachedBackend: KeyStorageBackend = "keyfile";

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  } else if (process.platform !== "win32") {
    try {
      fs.chmodSync(DATA_DIR, 0o700);
    } catch {
      // Ignore chmod errors
    }
  }
}

// --- macOS Keychain ---

function readFromMacKeychain(): Buffer | null {
  if (process.platform !== "darwin") return null;
  try {
    const hex = execFileSync(
      "/usr/bin/security",
      ["find-generic-password", "-a", KEYCHAIN_ACCOUNT, "-s", KEYCHAIN_SERVICE, "-w"],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 3000 }
    ).trim();
    const buf = Buffer.from(hex, "hex");
    return buf.length === 32 ? buf : null;
  } catch {
    return null;
  }
}

function writeToMacKeychain(key: Buffer): boolean {
  if (process.platform !== "darwin") return false;
  try {
    execFileSync(
      "/usr/bin/security",
      [
        "add-generic-password",
        "-U",
        "-a",
        KEYCHAIN_ACCOUNT,
        "-s",
        KEYCHAIN_SERVICE,
        "-l",
        "O-I-DU Encrypted Vault Key",
        "-w",
        key.toString("hex"),
      ],
      { stdio: ["ignore", "ignore", "ignore"], timeout: 3000 }
    );
    return true;
  } catch {
    return false;
  }
}

// --- Windows DPAPI (CurrentUser scope) ---

function readFromWindowsDpapi(): Buffer | null {
  if (process.platform !== "win32" || !fs.existsSync(DPAPI_KEY_PATH)) return null;
  try {
    const b64 = fs.readFileSync(DPAPI_KEY_PATH, "utf8").trim();
    if (!b64) return null;
    const ps = [
      "Add-Type -AssemblyName System.Security;",
      "$enc = [Convert]::FromBase64String($env:OIDU_DPAPI_IN);",
      "$raw = [System.Security.Cryptography.ProtectedData]::Unprotect($enc, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser);",
      "[Console]::Out.Write([System.Text.Encoding]::UTF8.GetString($raw));",
    ].join(" ");
    const hex = execFileSync(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", ps],
      {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
        timeout: 4000,
        env: { ...process.env, OIDU_DPAPI_IN: b64 },
      }
    ).trim();
    const buf = Buffer.from(hex, "hex");
    return buf.length === 32 ? buf : null;
  } catch {
    return null;
  }
}

function writeToWindowsDpapi(key: Buffer): boolean {
  if (process.platform !== "win32") return false;
  try {
    ensureDataDir();
    const ps = [
      "Add-Type -AssemblyName System.Security;",
      "$raw = [System.Text.Encoding]::UTF8.GetBytes($env:OIDU_DPAPI_RAW);",
      "$enc = [System.Security.Cryptography.ProtectedData]::Protect($raw, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser);",
      "[Console]::Out.Write([Convert]::ToBase64String($enc));",
    ].join(" ");
    const b64 = execFileSync(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", ps],
      {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
        timeout: 4000,
        env: { ...process.env, OIDU_DPAPI_RAW: key.toString("hex") },
      }
    ).trim();
    if (!b64) return false;
    fs.writeFileSync(DPAPI_KEY_PATH, b64 + "\n", { encoding: "utf8", mode: 0o600 });
    return true;
  } catch {
    return false;
  }
}

// --- Owner-only Keyfile Fallback ---

function readFromKeyfile(): Buffer | null {
  try {
    if (!fs.existsSync(FALLBACK_KEY_PATH)) return null;
    const hex = fs.readFileSync(FALLBACK_KEY_PATH, "utf8").trim();
    const buf = Buffer.from(hex, "hex");
    return buf.length === 32 ? buf : null;
  } catch {
    return null;
  }
}

function writeToKeyfile(key: Buffer): void {
  ensureDataDir();
  fs.writeFileSync(FALLBACK_KEY_PATH, key.toString("hex") + "\n", {
    encoding: "utf8",
    mode: 0o600,
  });
  if (process.platform !== "win32") {
    try {
      fs.chmodSync(FALLBACK_KEY_PATH, 0o600);
    } catch {
      // Ignore
    }
  }
}

export function getMasterKey(): { key: Buffer; backend: KeyStorageBackend } {
  if (cachedMasterKey) {
    return { key: cachedMasterKey, backend: cachedBackend };
  }

  ensureDataDir();

  const fromKeychain = readFromMacKeychain();
  if (fromKeychain) {
    cachedMasterKey = fromKeychain;
    cachedBackend = "keychain";
    return { key: cachedMasterKey, backend: cachedBackend };
  }

  const fromDpapi = readFromWindowsDpapi();
  if (fromDpapi) {
    cachedMasterKey = fromDpapi;
    cachedBackend = "dpapi";
    return { key: cachedMasterKey, backend: cachedBackend };
  }

  const fromFile = readFromKeyfile();
  if (fromFile) {
    if (writeToMacKeychain(fromFile)) {
      try {
        fs.unlinkSync(FALLBACK_KEY_PATH);
      } catch {
        // Ignore
      }
      cachedMasterKey = fromFile;
      cachedBackend = "keychain";
      return { key: cachedMasterKey, backend: cachedBackend };
    }
    if (writeToWindowsDpapi(fromFile)) {
      try {
        fs.unlinkSync(FALLBACK_KEY_PATH);
      } catch {
        // Ignore
      }
      cachedMasterKey = fromFile;
      cachedBackend = "dpapi";
      return { key: cachedMasterKey, backend: cachedBackend };
    }
    cachedMasterKey = fromFile;
    cachedBackend = "keyfile";
    return { key: cachedMasterKey, backend: cachedBackend };
  }

  const freshKey = crypto.randomBytes(32);
  if (writeToMacKeychain(freshKey)) {
    cachedMasterKey = freshKey;
    cachedBackend = "keychain";
  } else if (writeToWindowsDpapi(freshKey)) {
    cachedMasterKey = freshKey;
    cachedBackend = "dpapi";
  } else {
    writeToKeyfile(freshKey);
    cachedMasterKey = freshKey;
    cachedBackend = "keyfile";
  }
  return { key: cachedMasterKey, backend: cachedBackend };
}

export function deriveSubkey(purpose: string): Buffer {
  const { key } = getMasterKey();
  return Buffer.from(
    crypto.hkdfSync("sha256", key, Buffer.from("oidu-hkdf-v1", "utf8"), Buffer.from(purpose, "utf8"), 32)
  );
}

/**
 * Encrypts plaintext using AES-256-GCM with per-value random 12-byte IV and AAD binding.
 */
export function encryptText(plaintext: string, aad: string): string {
  const encKey = deriveSubkey("vault-data-aes-256-gcm");
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encKey, iv);
  cipher.setAAD(Buffer.from(aad, "utf8"));
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString("base64")}:${tag.toString("base64")}:${ciphertext.toString("base64")}`;
}

/**
 * Decrypts AES-256-GCM envelope ciphertext and verifies GCM authentication tag + AAD.
 */
export function decryptText(payload: string, aad: string): string {
  const parts = payload.split(":");
  if (parts.length !== 4 || parts[0] !== "v1") {
    throw new Error("Invalid encrypted payload format");
  }
  const iv = Buffer.from(parts[1], "base64");
  const tag = Buffer.from(parts[2], "base64");
  const ciphertext = Buffer.from(parts[3], "base64");
  if (iv.length !== 12 || tag.length !== 16) {
    throw new Error("Corrupted encryption metadata");
  }

  const encKey = deriveSubkey("vault-data-aes-256-gcm");
  const decipher = crypto.createDecipheriv("aes-256-gcm", encKey, iv);
  decipher.setAAD(Buffer.from(aad, "utf8"));
  decipher.setAuthTag(tag);
  const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return plain.toString("utf8");
}

/**
 * Hashes an App Lock passcode with scrypt (N=16384, r=8, p=1) and random 16-byte salt.
 */
export function hashPasscode(passcode: string): string {
  const salt = crypto.randomBytes(16);
  const derived = crypto.scryptSync(passcode, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt:16384:8:1:${salt.toString("base64")}:${derived.toString("base64")}`;
}

export function verifyPasscode(passcode: string, stored: string): boolean {
  const parts = stored.split(":");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  const salt = Buffer.from(parts[4], "base64");
  const expected = Buffer.from(parts[5], "base64");
  if (!Number.isFinite(N) || !Number.isFinite(r) || !Number.isFinite(p) || expected.length !== 64) {
    return false;
  }
  const derived = crypto.scryptSync(passcode, salt, 64, { N, r, p });
  return crypto.timingSafeEqual(derived, expected);
}

/**
 * ZTE routers expect uppercase hexadecimal SHA-256 digests.
 */
export function sha256Upper(input: string): string {
  return crypto.createHash("sha256").update(input, "utf8").digest("hex").toUpperCase();
}
