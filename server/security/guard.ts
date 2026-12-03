// Copyright (c) 2026 Wisdom (@wisdomdivine)
// SPDX-License-Identifier: AGPL-3.0-only

import type { MiddlewareHandler } from "hono";
import { parseCookie, SESSION_COOKIE_NAME, verifySessionToken } from "./session.js";
import { getAppLockState, hasEncryptedSecret } from "../db/store.js";
import { isAllowedHostHeader } from "../services/lan.js";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

const PUBLIC_API_PATHS = new Set([
  "/api/health",
  "/api/auth/status",
  "/api/auth/unlock",
  "/api/auth/lock",
]);

const SETUP_API_PATHS = new Set([
  "/api/health",
  "/api/auth/status",
  "/api/auth/unlock",
  "/api/auth/lock",
  "/api/auth/logout",
  "/api/vault/credentials",
  "/api/vault/applock",
]);

export const securityHeadersMiddleware: MiddlewareHandler = async (c, next) => {
  await next();
  c.header("X-Content-Type-Options", "nosniff");
  c.header("X-Frame-Options", "DENY");
  c.header("Referrer-Policy", "no-referrer");
  c.header("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  c.header(
    "Content-Security-Policy",
    [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline'",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com data:",
      "img-src 'self' data: blob:",
      "connect-src 'self'",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join("; ")
  );
};

export const hostAndCsrfGuard: MiddlewareHandler = async (c, next) => {
  const host = (c.req.header("host") ?? "").toLowerCase();
  if (!isAllowedHostHeader(host)) {
    return c.json({ error: "Blocked untrusted host header" }, 403);
  }

  if (c.req.path.startsWith("/api/") && MUTATING_METHODS.has(c.req.method)) {
    const origin = c.req.header("origin");
    if (origin) {
      try {
        const parsed = new URL(origin);
        if (!isAllowedHostHeader(parsed.host.toLowerCase())) {
          return c.json({ error: "Blocked untrusted request origin" }, 403);
        }
      } catch {
        return c.json({ error: "Invalid request origin" }, 403);
      }
    }

    const csrfHeader = c.req.header("x-oidu-csrf");
    if (csrfHeader !== "1") {
      return c.json({ error: "Missing security confirmation header" }, 403);
    }
  }

  await next();
};

export const appLockGuard: MiddlewareHandler = async (c, next) => {
  if (!c.req.path.startsWith("/api/")) {
    await next();
    return;
  }

  // 1. Enforce App Lock when enabled
  if (!PUBLIC_API_PATHS.has(c.req.path)) {
    const lock = getAppLockState();
    if (lock.enabled) {
      const token = parseCookie(c.req.header("cookie"), SESSION_COOKIE_NAME);
      if (!verifySessionToken(token, lock.sessionEpoch)) {
        return c.json({ error: "Dashboard is locked", locked: true }, 401);
      }
    }
  }

  // 2. Enforce completed vault setup before exposing any operational routes
  if (!SETUP_API_PATHS.has(c.req.path)) {
    const ready = hasEncryptedSecret("idu_password") && hasEncryptedSecret("odu_password");
    if (!ready) {
      return c.json({ error: "Sign in to both routers first", setupRequired: true }, 403);
    }
  }

  await next();
};
