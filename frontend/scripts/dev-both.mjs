import { spawn } from "node:child_process";
import { resolve } from "node:path";

const viteCommand = resolve("node_modules/vite/bin/vite.js");
const processes = [
  ["customer", ["--mode", "customer", "--host", "127.0.0.1", "--port", "5173", "--bypass-lock"]],
  ["admin", ["--mode", "admin", "--host", "127.0.0.1", "--port", "5174", "--bypass-lock"]],
].map(([name, args]) => {
  const child = spawn(process.execPath, [viteCommand, ...args], {
    stdio: "inherit",
    shell: false,
    env: { ...process.env },
  });
  child.on("error", (error) => {
    console.error(`[${name}] failed to start: ${error.message}`);
  });
  return { name, child };
});

let shuttingDown = false;
function stopAll(exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const { child } of processes) {
    if (!child.killed) {
      if (process.platform === "win32" && child.pid) {
        spawn("taskkill", ["/pid", String(child.pid), "/t", "/f"], { stdio: "ignore" });
      } else {
        child.kill("SIGTERM");
      }
    }
  }
  setTimeout(() => process.exit(exitCode), 250);
}

process.on("SIGINT", () => stopAll(0));
process.on("SIGTERM", () => stopAll(0));
for (const { child } of processes) {
  child.on("exit", (code) => {
    if (!shuttingDown && code && code !== 0) stopAll(code);
  });
}
