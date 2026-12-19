#!/usr/bin/env node
// pi-purge CLI：畀安裝器或終端直接調用補丁引擎（唔使開 pi）。
// 用法：node scripts/cli.mjs [status|apply|revert]
// node >= 23.6 直跑；22.6–23.5 要 --experimental-strip-types；更舊版本唔支援。
const command = process.argv[2] || "status";

const engine = await import(new URL("../lib/engine.ts", import.meta.url).href);
const tuning = await import(new URL("../lib/tuning.ts", import.meta.url).href);

if (command === "apply" || command === "revert") {
  const result = command === "apply" ? engine.applyPurge() : engine.revertPurge();
  console.log(result.lines.join("\n"));
  process.exitCode = result.ok ? 0 : 1;
} else if (command === "status") {
  const report = engine.statusPurge(tuning.readTuning());
  console.log(report.lines.join("\n"));
  process.exitCode = report.ok ? 0 : 1;
} else {
  console.error("用法：node scripts/cli.mjs [status|apply|revert]");
  process.exitCode = 2;
}
