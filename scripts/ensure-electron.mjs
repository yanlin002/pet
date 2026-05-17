import { existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const electronBinary = resolve(root, "node_modules", "electron", "dist", "electron.exe");

if (existsSync(electronBinary)) {
  process.exit(0);
}

console.log("[ensure-electron] Electron binary missing; rebuilding electron.");
execFileSync("npm.cmd", ["run", "repair:electron"], {
  cwd: root,
  stdio: "inherit",
  windowsHide: true,
});
