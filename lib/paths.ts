// pi-purge 路徑解析：對應 dsh-purge 的 findDshHome / host-layout。
// 託管安裝（pi-launcher.js）佈局：~/.pi/agent/install/releases/<version>/node_modules/@earendil-works/pi-coding-agent
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** pi agent 目錄（~/.pi/agent）。可用 PI_AGENT_DIR 覆蓋（非託管安裝時）。 */
export function agentDir(): string {
  const envDir = process.env.PI_AGENT_DIR;
  if (envDir && fs.existsSync(envDir)) return envDir;
  const home = path.join(os.homedir(), ".pi", "agent");
  if (fs.existsSync(home)) return home;
  return path.join(os.homedir(), ".pi");
}

/** pi-purge 數據目錄：狀態、調校、備份都放在呢度。 */
export function dataDir(): string {
  return path.join(agentDir(), "pi-purge");
}

/** 安裝根：pi-launcher 會設 PI_MANAGED_INSTALL_ROOT。 */
export function installRoot(): string {
  const envRoot = process.env.PI_MANAGED_INSTALL_ROOT;
  if (envRoot && fs.existsSync(envRoot)) return envRoot;
  return path.join(agentDir(), "install");
}

/** 當前 pi 版本（install/current-version 檔案內容）。 */
export function currentPiVersion(): string {
  const file = path.join(installRoot(), "current-version");
  try {
    return fs.readFileSync(file, "utf8").trim();
  } catch {
    return "";
  }
}

/** 當前 pi-coding-agent 包根目錄（補丁目標的基準路徑）。 */
export function pkgDir(): string {
  const version = currentPiVersion();
  if (!version) return "";
  return path.join(
    installRoot(),
    "releases",
    version,
    "node_modules",
    "@earendil-works",
    "pi-coding-agent",
  );
}

export function statePath(): string {
  return path.join(dataDir(), "state.json");
}

export function tuningPath(): string {
  return path.join(dataDir(), "tuning.json");
}

export function backupsDir(piVersion: string): string {
  return path.join(dataDir(), "backups", piVersion || "unknown");
}

/** 備份路徑：backups/<pi版本>/<檔案路徑換成 __>（首份原始備份，永不覆蓋）。 */
export function backupPathFor(piVersion: string, relFile: string): string {
  return path.join(backupsDir(piVersion), relFile.split(/[\\/]/).join("__"));
}

export function ensureDataDir(): void {
  fs.mkdirSync(dataDir(), { recursive: true });
}
