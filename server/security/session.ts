// Copyright (c) 2026 Wisdom (@wisdomdivine)
// SPDX-License-Identifier: AGPL-3.0-only

import crypto from "node:crypto";
import { deriveSubkey } from "./crypto.js";

export const SESSION_COOKIE_NAME = "oidu_session";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

interface SessionPayload {
  exp: number;
  epoch: number;
  nonce: string;
}

interface RateBucket {
  failures: number;
  lockedUntil: number;
}

const unlockAttempts = new Map<string, RateBucket>();

function signData(encodedPayload: string): string {
  const key = deriveSubkey("session-cookie-hmac-sha256");
  return crypto.createHmac("sha256", key).update(encodedPayload, "utf8").digest("base64url");
}

export function createSessionToken(epoch: number): string {
  const payload: SessionPayload = {
    exp: Date.now() + SESSION_TTL_MS,
    epoch,
    nonce: crypto.randomBytes(12).toString("base64url"),
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = signData(encoded);
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string | undefined, currentEpoch: number): boolean {
  if (!token) return false;
  const dot = token.indexOf(".");
  if (dot <= 0) return false;
  const encoded = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expectedSig = signData(encoded);

  const sigBuf = Buffer.from(sig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return false;
  }

  try {
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as SessionPayload;
    if (typeof payload.exp !== "number" || Date.now() > payload.exp) return false;
    if (payload.epoch !== currentEpoch) return false;
    return true;
  } catch {
    return false;
  }
}

export function buildSessionCookieHeader(token: string): string {
  const maxAge = Math.floor(SESSION_TTL_MS / 1000);
  return `${SESSION_COOKIE_NAME}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}`;
}

export function buildClearSessionCookieHeader(): string {
  return `${SESSION_COOKIE_NAME}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`;
}

export function parseCookie(cookieHeader: string | undefined, name: string): string | undefined {
  if (!cookieHeader) return undefined;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return undefined;
}

export function checkUnlockRateLimit(clientKey: string): { allowed: boolean; retryAfterSec: number } {
  const bucket = unlockAttempts.get(clientKey);
  if (!bucket) return { allowed: true, retryAfterSec: 0 };
  if (Date.now() < bucket.lockedUntil) {
    return {
      allowed: false,
      retryAfterSec: Math.ceil((bucket.lockedUntil - Date.now()) / 1000),
    };
  }
  return { allowed: true, retryAfterSec: 0 };
}

export function recordUnlockFailure(clientKey: string): { retryAfterSec: number } {
  const existing = unlockAttempts.get(clientKey) ?? { failures: 0, lockedUntil: 0 };
  const failures = existing.failures + 1;
  let lockedUntil = 0;
  if (failures >= 5) {
    const backoffSeconds = Math.min(300, 15 * Math.pow(2, failures - 5));
    lockedUntil = Date.now() + backoffSeconds * 1000;
  }
  unlockAttempts.set(clientKey, { failures, lockedUntil });
  return {
    retryAfterSec: lockedUntil ? Math.ceil((lockedUntil - Date.now()) / 1000) : 0,
  };
}

export function clearUnlockFailures(clientKey: string): void {
  unlockAttempts.delete(clientKey);
}
