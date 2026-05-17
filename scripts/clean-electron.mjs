import { rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = resolve(root, "dist-electron");

if (!outDir.startsWith(root)) {
  throw new Error(`Refusing to remove path outside project: ${outDir}`);
}

rmSync(outDir, { recursive: true, force: true });
