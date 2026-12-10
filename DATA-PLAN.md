# Data Plan

## Context provenance
- `學生用學校 Google 帳號登入，網域 dns.chanes.tc.edu.tw；老師也能登入看全班紀錄；紀錄姓名、班級、Google帳號、每題對錯、提示次數、星星、花費時間` (verbatim build request; defines login domain check, record fields, teacher view)
- `紀錄存到「數學島作答紀錄」試算表，試算表編號 18G5QGDPXnsDP1-O5kO2MJ-Kv3a9_QmG_Ib7-8s84-r0` (verbatim build request; the sync destination, ID used verbatim)
- `老師看紀錄要設密碼，第一次使用時由老師自行設定` (verbatim build request; teacher password is set by the teacher on first use — NOT pre-seeded; the password a user typed in an earlier chat turn is not carried in, per the latest instruction)
- `6 座主題島：計算島、速率迷宮、平均高塔、圓形圖森林、圖表觀測站和最終試煉，總共 18 題…每題有三層提示…依答對和提示次數給 1 到 3 顆星` (parent conversation; the existing game's structure, question topics and verified answers — e.g. 2.3+9.33+8.7+1.67=22, (914.4+85.6)×5.2=5200, 紅球 90/300=30%、圓心角 108 度 — carried into this version's question bank)
- Login note: a sandboxed artifact cannot run a real Google OAuth flow, so 「Google 帳號登入」 is implemented as entering the school Google account email, validated server-side to end with @dns.chanes.tc.edu.tw, plus name and class. This is stated honestly in the UI copy (輸入學校 Google 帳號) rather than faking an OAuth button.

## Tested sources
### Google Sheets — 數學島作答紀錄 (spreadsheet 18G5QGDPXnsDP1-O5kO2MJ-Kv3a9_QmG_Ib7-8s84-r0)
**Used by**: syncRecords action (via ctx.agent.spawnTask running the gws CLI), teacher dashboard sync status
**Test command**: `/opt/hatch/bin/hatch_gws_cli sheets status` → connected; `sheets spreadsheets get --params '{"spreadsheetId":"18G5QGDPXnsDP1-O5kO2MJ-Kv3a9_QmG_Ib7-8s84-r0"}'` → title 數學島作答紀錄, one tab 工作表1; `sheets spreadsheets values get` range 工作表1!A1:L5 → header row only
**Sample output**: Header row = 日期時間, 姓名, 班級, Google帳號, 關卡, 題目, 答對/答錯, 提示次數, 星星, 花費時間(秒), 總分 (11 columns, matches requested record fields)
**Processing**: Each answered question becomes one appended row in that exact column order. Local DB is the system of record (teacher dashboard reads it instantly); rows carry a synced flag and are appended to 工作表1 by a spawned agent task running `hatch_gws_cli sheets spreadsheets values append`; the callback action marks them synced. Append failures leave rows unsynced and visible, never lost.

## Long-term data behavior
- **Refresh policy**: No scheduled refresh. Sheet sync is event-driven: auto-sync after each completed level, plus a manual 「同步到試算表」 button in the teacher dashboard.
- **Growth**: One DB row per answered question per student attempt; one sheet row per answer. Teacher settings (password hash) is a single row, set once.
- **Ordering**: Records newest-first in dashboard; sheet rows appended chronologically.
- **Time semantics**: answered_at stored as an instant, rendered in Asia/Taipei; per-question elapsed seconds measured client-side from question display to answer submission.

## Rejected approaches
- **Tried**: Real Google OAuth sign-in inside the artifact
  **Why rejected**: The sandboxed iframe has no OAuth client/redirect surface; faking a Google sign-in button would be dishonest. Domain-validated account entry is the truthful equivalent available on this platform.
- **Tried**: Writing to Sheets directly from the action via fetch
  **Why rejected**: Actions have no Google credentials; the only sanctioned route is the connector CLI, reachable from actions only through ctx.agent.spawnTask.
