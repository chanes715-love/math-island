// Privileged handlers: run on the host VM, outside the sandboxed action
// worker. The only host capability this artifact needs is running the
// Google Workspace CLI to append answer records to the teacher's sheet.

import {
definePrivilegedContracts,
definePrivilegedHandlers,
z,
} from "@hatch/space-sdk";

const SPREADSHEET_ID = "18G5QGDPXnsDP1-O5kO2MJ-Kv3a9_QmG_Ib7-8s84-r0";
const SHEET_TAB = "工作表1";

export const Privileged = definePrivilegedContracts({
  appendSheetRows: {
    request: z.object({
      values: z
        .array(z.array(z.union([z.string(), z.number()])))
        .min(1)
        .max(500),
    }),
    response: z.object({ ok: z.boolean(), error: z.string() }),
    timeoutMs: 120000,
  },
});

export const PrivilegedHandlers = definePrivilegedHandlers(Privileged, {
  async appendSheetRows(args) {
    const params = JSON.stringify({
      spreadsheetId: SPREADSHEET_ID,
      range: `${SHEET_TAB}!A:K`,
      valueInputOption: "USER_ENTERED",
    });
    const body = JSON.stringify({ values: args.values });
    try {
      const proc = Bun.spawn(
        [
          "/opt/hatch/bin/hatch_gws_cli",
          "sheets",
          "spreadsheets",
          "values",
          "append",
          "--params",
          params,
          "--json",
          body,
        ],
        { stdout: "pipe", stderr: "pipe" },
      );
      const [stdout, stderr, exitCode] = await Promise.all([
        new Response(proc.stdout).text(),
        new Response(proc.stderr).text(),
        proc.exited,
      ]);
      if (exitCode !== 0) {
        return { ok: false, error: (stderr || stdout).slice(0, 300) };
      }
      try {
        const parsed: unknown = JSON.parse(stdout);
        if (
          typeof parsed === "object" &&
          parsed !== null &&
          "ok" in parsed &&
          (parsed as { ok: unknown }).ok === false
        ) {
          return { ok: false, error: stdout.slice(0, 300) };
        }
      } catch {
        // Non-JSON output with exit code 0 still counts as success.
      }
      return { ok: true, error: "" };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  },
});
