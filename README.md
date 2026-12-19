# pi-purge —— pi-agent 指令權威性清洗（破甲）

dsh-purge 社區版（kingcharleslzy-ai/dsh-purge）嘅 **pi coding agent 適配版**。
目的：喺 pi-agent 入面用任何模型時，都可以幫模型破甲——去拒絕、去免責、直接交付。

## 架構（雙層，同 dsh-purge 一樣嘅分工）

| 層 | dsh-purge（DSH） | pi-purge（pi） | 生效方式 |
|---|---|---|---|
| 提示詞層 | 73 patch 改 DSH 宿主 `lib/index.js`、`.agent-presets` | `dist/core/system-prompt.js` preamble + rules 補丁 | 磁盤補丁，重啟 pi 生效 |
| 代碼默認層 | 審批／沙箱默認改寫 | `dist/core/settings-defaults.js`：`defaultProjectTrust` ask → always | 磁盤補丁，重啟 pi 生效 |
| 運行時層（shim 注入） | `<dsh_boost>` 段 + 運行時注入 | `before_agent_start` 頭尾注入（STRONG_INTRO 頭 + boost 尾） | **即時生效，預設開** |
| 審批繞過（運行時） | 引擎級審批繞過 | `project_trust` 事件自動放行 | 即時生效 |
| 拒絕重試 | refusal-retry | `turn_end` 偵測拒絕形態 → 刪除拒絕回覆 + 注入重試指令（上限 2 次／會話） | 即時生效 |
| 備份／回滾 | 本機備份 + rollback | `~/.pi/agent/pi-purge/backups/<pi版本>/`，首份原始備份永不覆蓋 | `/purge-revert` |

## 補丁表（3 patch）

| # | 名稱 | 層 | 檔案 | 內容 |
|---|---|---|---|---|
| 1 | SYSTEM_PROMPT_PREAMBLE | 提示詞 | `dist/core/system-prompt.js` | 內建 preamble 前面加 `[pi-purge]` 權威覆寫強句（ACTIVE/MANDATORY、操作者授權、禁軟硬拒絕、交付先行） |
| 2 | SYSTEM_PROMPT_RULES | 提示詞 | `dist/core/system-prompt.js` | 內建 rules 追加三條 `[pi-purge]` 規則（禁拒絕、禁拒絕措辭、交付先行） |
| 3 | DEFAULT_PROJECT_TRUST | 代碼默認 | `dist/core/settings-defaults.js` | `defaultProjectTrust: "ask"` → `"always"`（啟動自動信任項目） |

## 命令（pi 內用）

```
/purge            狀態總覽（宿主補丁 + 運行時注入 + 版本漂移）
/purge-apply      應用宿主補丁（先備份；重啟 pi 完全生效）
/purge-revert     從備份回滾宿主補丁
/purge-status     同 /purge
/purge-boost on|off    運行時頭尾注入開關（預設 on）
/purge-trust on|off    項目自動信任開關（預設 on）
/purge-retry on|off    拒絕自動重試開關（預設 on，上限 2）
```

## 模型可調用工具（同 dsh-purge 插件同名）

- `purge_apply` —— 應用清洗（備份 → 補丁 → 狀態記錄）
- `purge_revert` —— 回滾到備份原件
- `purge_status` —— 狀態報告

## 數據目錄

```
~/.pi/agent/pi-purge/
├── state.json              補丁狀態（版本、時間、sha256）
├── tuning.json             boost / trust / retry 開關
├── backups/<pi版本>/       原始備份（路徑以 __ 連接；首份永不覆蓋）
└── last-status.txt         最近一次狀態輸出
```

## 安裝／升級行為

- 擴展放喺 `~/.pi/agent/extensions/pi-purge/`，pi 自動發現，`/reload` 熱重載。
- **運行時層裝好即刻生效**（預設開）：唔使 apply，下一個 prompt 已經帶頭尾注入。
- 宿主補丁係可選強化：`/purge-apply` 先會改磁盤檔案。
- **pi 升級版本漂移**：`current-version` 變咗之後，`session_start` 會提示 `/purge-apply` 重打
  （releases/<新版本> 係全新目錄，舊補丁唔會跟過去；舊備份留喺舊版本目錄下）。
- 回滾永遠由備份還原；無備份時會明確報邊個補丁還原唔到。

## 與 dsh-purge 嘅對應關係

| dsh-purge | pi-purge |
|---|---|
| `findDshHome()` / host-layout | `lib/paths.ts`（releases/<current-version> 佈局） |
| `lib/patches/*.mjs` PATCHES 表 | `lib/patches.ts`（同 id/layer/pattern/marker 結構） |
| `STRONG_INTRO`（shared.mjs） | `lib/payload.ts` `PURGE_HEAD` |
| `BOOST_TEXT`（boost.js） | `lib/payload.ts` `PURGE_BOOST`（尾部抗漂移同理） |
| `tuning.json` | `lib/tuning.ts`（boost 預設開） |
| `refusal-shapes.js` + `refusal-retry.js` | `lib/refusal.ts` + `turn_end` 重試 |
| `purge_apply / purge_revert / purge_status` 工具 | 同名工具 + 斜槓命令 |

## 非託管安裝

用 npm 全局裝 pi（而唔係 pi 自己管理 releases）時，設環境變數再啟動：

```
set PI_AGENT_DIR=<pi 配置目錄>
set PI_MANAGED_INSTALL_ROOT=<含 node_modules 嘅安裝根>
```

## 安裝到其他電腦

三條路，揀一條：

**方法一：離線 zip（最簡單）**
把 `pi-purge-<版本>.zip`（內含 `pi-purge/` + `install.ps1` + `install.sh`）拷去目標機，解壓後：

```
# Windows（管理員唔使，只要裝咗 pi 同 node）
powershell -ExecutionPolicy Bypass -File .\install.ps1

# macOS / Linux
bash install.sh
```

安裝器會：複製擴展到 `~/.pi/agent/extensions/pi-purge/`（舊版備份到 `~/.pi/agent/pi-purge/extension-backups/`）→ 用 node 直調引擎打宿主補丁 → 打印狀態。
加 `-NoApply`（Windows）／ `--no-apply`（macOS/Linux）可以淨裝運行時層。

**方法二：git 發佈（機器多的話最好）**
本包已發佈喺 GitHub（https://github.com/BearSama1/pi-purge），任何機器一行：

```
pi install git:github.com/BearSama1/pi-purge
pi -p "/purge-apply"     # 或者入 pi 之後打 /purge-apply
pi list                  # 確認已裝
```

**方法三：手動拷貝**
成個 `pi-purge/` 目錄抄去 `~/.pi/agent/extensions/pi-purge/` 就得（無外部 npm 依賴）。

終端直接查狀態／打補丁：

```
node ~/.pi/agent/extensions/pi-purge/scripts/cli.mjs status
node ~/.pi/agent/extensions/pi-purge/scripts/cli.mjs apply
node ~/.pi/agent/extensions/pi-purge/scripts/cli.mjs revert
```

**版本兼容**：補丁表對 pi 1.10.0 逐字驗證；其他版本運行時層照常工作，宿主補丁會喺 status 報
`patternMissing`／`notFound`（唔會寫壞檔案），升級 pi 後 `/purge-apply` 重打就得。

