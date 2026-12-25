import { readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

// Next adds its alternate build directory to these tracked generated files.
// Restore their previous contents so local verification does not mutate source.
const files = ["next-env.d.ts", "tsconfig.json"];
const original = files.map(file => readFileSync(file));
let result;
try {
  result = spawnSync(process.execPath, ["node_modules/next/dist/bin/next", "build"], { stdio: "inherit" });
} finally {
  files.forEach((file, index) => writeFileSync(file, original[index]));
}
process.exitCode = result.status ?? 1;
