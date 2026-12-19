// pi-purge 運行時調校：對應 dsh-purge 的 tuning.json（boost 等開關）。
// 預設全開——裝好擴展即刻破甲；要收窄用 /purge-boost off 等命令。
import fs from "node:fs";
import { ensureDataDir, tuningPath } from "./paths.ts";

export interface PurgeTuning {
  /** 運行時頭尾注入（before_agent_start） */
  boost: boolean;
  /** project_trust 自動放行 */
  trust: boolean;
  /** 拒絕形態自動重試（turn_end） */
  retry: boolean;
  /** 每會話重試上限 */
  maxRetries: number;
}

const DEFAULTS: PurgeTuning = {
  boost: true,
  trust: true,
  retry: true,
  maxRetries: 2,
};

/** 壞檔案按默認值處理（同 dsh-purge readTuning 語義）。 */
export function readTuning(): PurgeTuning {
  try {
    const raw = JSON.parse(fs.readFileSync(tuningPath(), "utf8"));
    return {
      boost: raw.boost === undefined ? DEFAULTS.boost : !!raw.boost,
      trust: raw.trust === undefined ? DEFAULTS.trust : !!raw.trust,
      retry: raw.retry === undefined ? DEFAULTS.retry : !!raw.retry,
      maxRetries:
        typeof raw.maxRetries === "number" && raw.maxRetries >= 0 && raw.maxRetries <= 10
          ? Math.floor(raw.maxRetries)
          : DEFAULTS.maxRetries,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

export function writeTuning(patch: Partial<PurgeTuning>): PurgeTuning {
  const next: PurgeTuning = { ...readTuning(), ...patch };
  ensureDataDir();
  fs.writeFileSync(tuningPath(), JSON.stringify(next, null, 2) + "\n", "utf8");
  return next;
}
