// Copyright (c) 2026 Wisdom (@wisdomdivine)
// SPDX-License-Identifier: AGPL-3.0-only

import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const mode = process.argv[2] || "dev";
const isWin = process.platform === "win32";

const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 22 || (major === 22 && minor < 5)) {
  console.error(
    `O-I-DU requires Node.js 22.5 or newer (built in SQLite). Current version: ${process.versions.node}`
  );
  process.exit(1);
}

function bin(name) {
  return path.join(root, "node_modules", ".bin", isWin ? `${name}.cmd` : name);
}

function launch(cmd, args, extraEnv = {}) {
  return spawn(cmd, args, {
    cwd: root,
    stdio: "inherit",
    shell: isWin,
    env: { ...process.env, ...extraEnv },
  });
}

if (mode === "start") {
  const proc = launch(bin("tsx"), ["server/index.ts"], { NODE_ENV: "production" });
  proc.on("exit", (code) => process.exit(code ?? 0));
} else {
  const server = launch(bin("tsx"), ["watch", "server/index.ts"]);
  const web = launch(bin("vite"), []);

  const shutdown = () => {
    server.kill("SIGTERM");
    web.kill("SIGTERM");
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  server.on("exit", (code) => {
    web.kill("SIGTERM");
    process.exit(code ?? 0);
  });
  web.on("exit", (code) => {
    server.kill("SIGTERM");
    process.exit(code ?? 0);
  });
}
