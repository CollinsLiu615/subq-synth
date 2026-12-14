#!/usr/bin/env node
/**
 * One-command launcher: start the app on port 3250 (production build when one
 * exists, dev mode otherwise), wait until it answers, then open the browser.
 * Cross-platform, no dependencies.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { platform } from "node:os";

const PORT = 3250;
const URL = `http://127.0.0.1:${PORT}`;

async function isUp() {
  try {
    const response = await fetch(URL, { method: "HEAD" });
    return response.status < 500;
  } catch {
    return false;
  }
}

if (await isUp()) {
  console.log(`\n  SubQ Synth is already running → ${URL}\n`);
  openBrowser(URL);
  process.exit(0);
}

// `next start` needs a build. Prefer it: no HMR websocket, no dev overlay.
const hasBuild = existsSync(join(process.cwd(), ".next", "BUILD_ID"));
if (!hasBuild) {
  console.log("No production build found; building once…");
  const build = spawnSync("npx", ["next", "build"], {
    stdio: "inherit",
    shell: platform() === "win32",
  });
  if (build.status !== 0) {
    console.error("Build failed. Run `npm run dev` for development mode instead.");
    process.exit(build.status ?? 1);
  }
}

const child = spawn("npx", ["next", "start", "-p", String(PORT), "-H", "127.0.0.1"], {
  stdio: "inherit",
  shell: platform() === "win32",
});

let opened = false;

async function probe() {
  for (let attempt = 0; attempt < 120 && !opened; attempt++) {
    if (await isUp()) {
      opened = true;
      openBrowser(URL);
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  if (!opened) {
    console.error(`\nSubQ Synth did not answer on ${URL}. Open it manually.\n`);
  }
}

function openBrowser(url) {
  const os = platform();
  const command = os === "darwin" ? "open" : os === "win32" ? "cmd" : "xdg-open";
  const args = os === "win32" ? ["/c", "start", "", url] : [url];
  spawn(command, args, { stdio: "ignore", detached: true }).unref();
  console.log(`\n  SubQ Synth → ${url}\n`);
}

// Open the browser as soon as the app answers; keep the server in the foreground.
void probe();

const shutdown = () => {
  child.kill("SIGINT");
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
child.on("exit", (code) => process.exit(code ?? 0));
