// T2 — kompresi geometri (meshopt) + validasi glTF.
// Tekstur: tidak ada (warna di-bake ke COLOR_0), jadi tahap KTX2 tidak diperlukan.
// Jalankan: npm run optimize:assets
import { execFileSync } from "node:child_process";
import { readdirSync, statSync, renameSync, mkdirSync } from "node:fs";
import { join, basename } from "node:path";

const root = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const modelsDir = join(root, "public", "assets", "models");
const tmpDir = join(root, ".tmp-optimized");
mkdirSync(tmpDir, { recursive: true });

const cli = join(root, "node_modules", "@gltf-transform", "cli", "bin", "cli.js");
const run = (args) => execFileSync(process.execPath, [cli, ...args], { stdio: ["ignore", "ignore", "pipe"] });
const files = readdirSync(modelsDir).filter((f) => f.endsWith(".glb"));

const kb = (n) => `${(n / 1024).toFixed(0)} KB`;

for (const file of files) {
  const src = join(modelsDir, file);
  const out = join(tmpDir, file);
  const before = statSync(src).size;
  run(["optimize", src, out, "--compress", "meshopt", "--texture-compress", "false"]);
  const after = statSync(out).size;
  console.log(`${basename(file).padEnd(30)} ${kb(before).padStart(9)} -> ${kb(after).padStart(9)}  (-${(100 - (after / before) * 100).toFixed(0)}%)`);
  renameSync(out, src);
}

console.log("\nvalidate:");
let failed = 0;
for (const file of files) {
  const src = join(modelsDir, file);
  try {
    run(["validate", src]);
    console.log(`  ok   ${file}`);
  } catch (err) {
    failed++;
    console.log(`  FAIL ${file}`);
    console.log(String(err.stderr ?? err).slice(0, 600));
  }
}
if (failed) {
  console.error(`\n${failed} file gagal validasi`);
  process.exit(1);
}
console.log("\nSemua GLB valid.");
