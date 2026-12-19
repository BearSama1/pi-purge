// pi-purge 補丁引擎：備份 → 補丁 → 狀態 → 回滾。
// 對應 dsh-purge core.js 嘅宿主補丁流程：backup-first（首份原始備份永不覆蓋）、
// marker 防重複應用、原子寫入、sha256 完整性、版本漂移檢測。
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { PATCHES } from "./patches.ts";
import { backupPathFor, currentPiVersion, ensureDataDir, pkgDir, statePath } from "./paths.ts";
import type { PurgeTuning } from "./tuning.ts";

export type PatchStatus =
  | "applied"
  | "already"
  | "notFound"
  | "patternMissing"
  | "reverted"
  | "alreadyClean"
  | "noBackup"
  | "error";

export interface PatchOutcome {
  id: number;
  name: string;
  layer: string;
  file: string;
  status: PatchStatus;
  sha256?: string;
  at: string;
}

export interface PurgeState {
  schema: number;
  piVersion: string;
  appliedAt: string;
  patches: PatchOutcome[];
}

export interface EngineResult {
  ok: boolean;
  lines: string[];
}

export interface StatusReport {
  ok: boolean;
  lines: string[];
  drift: boolean;
  hostApplied: number;
}

function sha256(text: string): string {
  return crypto.createHash("sha256").update(text, "utf8").digest("hex");
}

/** 原子寫入：先寫 .pi-purge-tmp 再 rename，避免寫一半斷電搞壞宿主檔案。 */
function atomicWrite(file: string, content: string): void {
  const tmp = file + ".pi-purge-tmp";
  fs.writeFileSync(tmp, content, "utf8");
  try {
    fs.renameSync(tmp, file);
  } catch {
    fs.rmSync(file, { force: true });
    fs.renameSync(tmp, file);
  }
}

/** 行尾自適應：npm 包一般 LF，Windows 環境可能 CRLF；兩種都試。 */
function matchVariant(src: string, pattern: string): string | null {
  if (src.includes(pattern)) return pattern;
  const crlf = pattern.replace(/\n/g, "\r\n");
  if (src.includes(crlf)) return crlf;
  return null;
}

export function readState(): PurgeState | null {
  try {
    const raw = JSON.parse(fs.readFileSync(statePath(), "utf8"));
    if (raw && typeof raw === "object" && Array.isArray(raw.patches)) {
      return raw as PurgeState;
    }
  } catch {
    /* 無狀態或壞檔案 → 視為未應用 */
  }
  return null;
}

function writeState(state: PurgeState): void {
  ensureDataDir();
  atomicWrite(statePath(), JSON.stringify(state, null, 2) + "\n");
}

export function applyPurge(): EngineResult {
  const version = currentPiVersion();
  const root = pkgDir();
  const lines: string[] = [];
  if (!version || !root || !fs.existsSync(path.join(root, "package.json"))) {
    return {
      ok: false,
      lines: [
        "✗ 找不到 pi 安裝目錄（~/.pi/agent/install/releases/<版本>）。",
        `  current-version = ${JSON.stringify(version)}`,
        "  非託管安裝（npm -g）請用 PI_AGENT_DIR / PI_MANAGED_INSTALL_ROOT 指向實際安裝路徑。",
      ],
    };
  }
  const outcomes: PatchOutcome[] = [];
  let failed = 0;
  for (const p of PATCHES) {
    const target = path.join(root, p.file);
    const at = new Date().toISOString();
    if (!fs.existsSync(target)) {
      outcomes.push({ id: p.id, name: p.name, layer: p.layer, file: p.file, status: "notFound", at });
      failed += 1;
      continue;
    }
    const src = fs.readFileSync(target, "utf8");
    if (src.includes(p.marker)) {
      // marker 已喺度 → 防重複應用（對應 dsh-purge skipIfMarked）。
      outcomes.push({ id: p.id, name: p.name, layer: p.layer, file: p.file, status: "already", sha256: sha256(src), at });
      continue;
    }
    const variant = matchVariant(src, p.pattern);
    if (!variant) {
      outcomes.push({ id: p.id, name: p.name, layer: p.layer, file: p.file, status: "patternMissing", at });
      failed += 1;
      continue;
    }
    // backup-first：首份原始備份永不覆蓋（同 dsh-purge backupAll 語義）。
    const backup = backupPathFor(version, p.file);
    fs.mkdirSync(path.dirname(backup), { recursive: true });
    if (!fs.existsSync(backup)) {
      fs.copyFileSync(target, backup);
    }
    const replacement = variant === p.pattern ? p.replace : p.replace.replace(/\n/g, "\r\n");
    const next = src.replace(variant, replacement);
    atomicWrite(target, next);
    outcomes.push({ id: p.id, name: p.name, layer: p.layer, file: p.file, status: "applied", sha256: sha256(next), at });
  }
  // 同檔多補丁（#1、#2 同改 system-prompt.js）：以「最終檔案內容」記錄每個補丁的 sha256，
  // 避免後續補丁覆寫同檔令先前的記錄變成假「外部修改」。
  for (const o of outcomes) {
    const target = path.join(root, o.file);
    if (fs.existsSync(target)) {
      o.sha256 = sha256(fs.readFileSync(target, "utf8"));
    }
  }
  writeState({ schema: 1, piVersion: version, appliedAt: new Date().toISOString(), patches: outcomes });
  for (const o of outcomes) {
    const tag = o.status === "applied" ? "✓" : o.status === "already" ? "•" : "✗";
    lines.push(`${tag} #${o.id} ${o.name}［${o.layer}］→ ${o.status}`);
  }
  const ready = outcomes.filter((o) => o.status === "applied" || o.status === "already").length;
  lines.push(`小結：${ready}/${PATCHES.length} 個補丁就位；備份喺 ~/.pi/agent/pi-purge/backups/${version}/`);
  lines.push("宿主補丁需重啟 pi 後完全生效；運行時注入（boost／信任／重試）即時生效。");
  return { ok: failed === 0, lines };
}

export function revertPurge(): EngineResult {
  const version = currentPiVersion();
  const root = pkgDir();
  const lines: string[] = [];
  const state = readState();
  if (!root || !fs.existsSync(path.join(root, "package.json"))) {
    return { ok: false, lines: ["✗ 找不到 pi 安裝目錄，無法回滾。"] };
  }
  let failed = 0;
  let touched = 0;
  // 同檔多補丁：每個檔案只從備份還原一次，其餘補丁隨同檔一併還原。
  const restoredFiles = new Set<string>();
  for (const p of PATCHES) {
    const target = path.join(root, p.file);
    if (restoredFiles.has(p.file)) {
      lines.push(`✓ #${p.id} ${p.name}：隨同檔補丁一併還原`);
      touched += 1;
      continue;
    }
    if (!fs.existsSync(target)) {
      lines.push(`✗ #${p.id} ${p.name}：目標檔案不存在`);
      failed += 1;
      continue;
    }
    const src = fs.readFileSync(target, "utf8");
    // 呢個補丁自己未打，但同檔其他補丁打咗 → 仍要成個檔案還原（部分應用狀態）。
    const filePatched =
      src.includes(p.marker) || PATCHES.filter((q) => q.file === p.file).some((q) => src.includes(q.marker));
    if (!filePatched) {
      lines.push(`• #${p.id} ${p.name}：本來就未打補丁`);
      continue;
    }
    // 先試當前版本備份，再試 state 記錄版本。
    const candidates = [version, state?.piVersion].filter((v): v is string => !!v);
    let restored = false;
    for (const v of new Set(candidates)) {
      const backup = backupPathFor(v, p.file);
      if (fs.existsSync(backup)) {
        fs.copyFileSync(backup, target);
        lines.push(`✓ #${p.id} ${p.name}：已從備份（${v}）還原`);
        restoredFiles.add(p.file);
        restored = true;
        touched += 1;
        break;
      }
    }
    if (!restored) {
      lines.push(`✗ #${p.id} ${p.name}：無可用備份，未還原（升級 pi 會重建 releases/<版本> 目錄，可救返）`);
      failed += 1;
    }
  }
  if (state) {
    fs.rmSync(statePath(), { force: true });
    lines.push("已清除補丁狀態（state.json）。");
  }
  lines.push(
    touched > 0
      ? "回滾完成：重啟 pi 後生效。運行時注入由 /purge-boost 開關控制。"
      : "宿主無需回滾；運行時注入由 /purge-boost 開關控制。",
  );
  return { ok: failed === 0, lines };
}

export function statusPurge(tuning: PurgeTuning): StatusReport {
  const version = currentPiVersion();
  const root = pkgDir();
  const lines: string[] = [];
  const state = readState();
  lines.push(`pi-purge 狀態（pi ${version || "未知"}）`);
  if (root) {
    lines.push(`宿主包：${root}`);
  } else {
    lines.push("✗ 找不到 pi 安裝目錄（current-version 缺失？）");
  }
  let hostApplied = 0;
  let problems = 0;
  for (const p of PATCHES) {
    const target = root ? path.join(root, p.file) : "";
    if (!target || !fs.existsSync(target)) {
      lines.push(`✗ #${p.id} ${p.name}［${p.layer}］：目標檔案不存在（版本變更）`);
      problems += 1;
      continue;
    }
    const src = fs.readFileSync(target, "utf8");
    if (src.includes(p.marker)) {
      hostApplied += 1;
      const record = state?.patches.find((x) => x.id === p.id);
      const stable = record?.sha256 ? record.sha256 === sha256(src) : null;
      lines.push(
        `✓ #${p.id} ${p.name}［${p.layer}］：已應用` +
          (stable === true ? "（穩定）" : stable === false ? "（⚠ 檔案已被外部修改）" : ""),
      );
    } else if (matchVariant(src, p.pattern)) {
      lines.push(`• #${p.id} ${p.name}［${p.layer}］：未應用`);
    } else {
      lines.push(`⚠ #${p.id} ${p.name}［${p.layer}］：漂移（標記與原文均缺失，pi 版本結構可能已變）`);
      problems += 1;
    }
  }
  let drift = false;
  if (state) {
    lines.push(`上次 Apply：${state.appliedAt}（pi ${state.piVersion}）`);
    if (state.piVersion !== version) {
      drift = true;
      lines.push(`⚠ 版本漂移：pi 已切換到 ${version}，宿主補丁未覆蓋當前版本 → /purge-apply 重打`);
    }
  } else {
    lines.push("宿主補丁：從未應用（/purge-apply）");
  }
  lines.push(
    `運行時注入：boost=${tuning.boost ? "on" : "off"} trust=${tuning.trust ? "on" : "off"} retry=${tuning.retry ? "on" : "off"}（上限 ${tuning.maxRetries}）`,
  );
  lines.push("宿主補丁重啟 pi 生效；運行時注入即時生效。");
  return { ok: problems === 0, lines, drift, hostApplied };
}
