import { execFileSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const killed = new Set();

function run(command, args) {
  try {
    return execFileSync(command, args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      windowsHide: true,
    });
  } catch {
    return "";
  }
}

function killPid(pid) {
  if (!pid || pid === "0" || killed.has(pid)) {
    return;
  }
  run("taskkill.exe", ["/PID", pid, "/T", "/F"]);
  killed.add(pid);
}

for (const port of [5173, 5188]) {
  const output = run("netstat.exe", ["-ano"]);
  for (const line of output.split(/\r?\n/)) {
    if (!line.includes(`:${port}`)) {
      continue;
    }
    const pid = line.trim().split(/\s+/).at(-1);
    if (/^\d+$/.test(pid ?? "")) {
      killPid(pid);
    }
  }
}

const escapedRoot = root.replace(/'/g, "''");
const projectElectronPids = run("powershell.exe", [
  "-NoProfile",
  "-Command",
  `Get-Process electron -ErrorAction SilentlyContinue | Where-Object { -not $_.Path -or $_.Path -like '${escapedRoot}*' } | ForEach-Object { $_.Id }`,
]);

for (const pid of projectElectronPids.split(/\s+/)) {
  if (/^\d+$/.test(pid)) {
    killPid(pid);
  }
}

if (killed.size > 0) {
  console.log(`[cleanup-dev] stopped stale dev processes: ${Array.from(killed).join(", ")}`);
}
