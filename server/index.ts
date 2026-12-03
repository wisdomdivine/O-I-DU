// Copyright (c) 2026 Wisdom (@wisdomdivine)
// SPDX-License-Identifier: AGPL-3.0-only

import fs from "node:fs";
import path from "node:path";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { getDb } from "./db/store.js";
import { createApiRoutes } from "./routes/api.js";
import {
  appLockGuard,
  hostAndCsrfGuard,
  securityHeadersMiddleware,
} from "./security/guard.js";
import { startBackgroundCollector } from "./services/collector.js";
import { initLanManager } from "./services/lan.js";

const PORT = Number(process.env.OIDU_PORT) || 4719;
const HOST = "127.0.0.1";

// Initialize encrypted vault & SQLite database before accepting connections
getDb();
startBackgroundCollector();

const app = new Hono();

app.use("*", securityHeadersMiddleware);
app.use("*", hostAndCsrfGuard);
app.use("/api/*", appLockGuard);

app.route("/api", createApiRoutes());

// Serve built production frontend when dist/ exists
const distDir = path.resolve(process.cwd(), "dist");
if (fs.existsSync(distDir)) {
  app.use("/*", serveStatic({ root: "./dist" }));
  app.get("*", (c) => {
    const html = fs.readFileSync(path.join(distDir, "index.html"), "utf8");
    return c.html(html);
  });
}

serve(
  {
    fetch: app.fetch,
    hostname: HOST,
    port: PORT,
  },
  () => {
    console.log(`O-I-DU local server listening on http://${HOST}:${PORT}`);
    initLanManager(app, PORT);
  }
);
