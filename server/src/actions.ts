// Actions for 數學島登入紀錄版.
//
// - Students "sign in" with their school Google account email; the server
//   only accepts addresses ending in @dns.chanes.tc.edu.tw.
// - Every answered question is stored as one row in answer_records and later
//   appended to the teacher's Google Sheet 「數學島作答紀錄」
//   (18G5QGDPXnsDP1-O5kO2MJ-Kv3a9_QmG_Ib7-8s84-r0, tab 工作表1).
// - The teacher dashboard is gated by a password the teacher sets on first
//   use; only its SHA-256 hash is stored.

import {
defineAction,
z,
type ActionsModule,
type Ctx,
} from "@hatch/space-sdk";
import { asc, eq } from "drizzle-orm";
import { Privileged } from "@space/privileged";
import * as schema from "./schema";

const SCHOOL_DOMAIN = "@dns.chanes.tc.edu.tw";

async function hashPassword(password: string): Promise<string> {
  const data = new TextEncoder().encode(`math-island:${password}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function teacherPasswordOk(ctx: Ctx, password: string): Promise<boolean> {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.teacherSettings)
    .where(eq(schema.teacherSettings.id, 1))
    .limit(1);
  const setting = rows[0];
  if (!setting) return false;
  return setting.passwordHash === (await hashPassword(password));
}

function formatTaipeiTime(date: Date): string {
  const parts = new Intl.DateTimeFormat("zh-TW", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}/${get("month")}/${get("day")} ${get("hour")}:${get("minute")}:${get("second")}`;
}

const recordShape = z.object({
  id: z.number(),
  studentName: z.string(),
  studentClass: z.string(),
  email: z.string(),
  levelIndex: z.number(),
  levelName: z.string(),
  questionIndex: z.number(),
  questionText: z.string(),
  correct: z.boolean(),
  hintsUsed: z.number(),
  stars: z.number(),
  seconds: z.number(),
  score: z.number(),
  synced: z.boolean(),
  answeredAt: z.string(),
});

const okResponse = z.object({ ok: z.literal(true) });

export const Actions = {
  getTeacherStatus: defineAction({
    description:
      "Reports whether the teacher dashboard password has been set yet (it is set by the teacher on first use).",
    request: z.object({}),
    response: z.object({ passwordSet: z.boolean() }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select({ id: schema.teacherSettings.id })
        .from(schema.teacherSettings)
        .where(eq(schema.teacherSettings.id, 1))
        .limit(1);
      return { passwordSet: rows.length > 0 };
    },
  }),

  setTeacherPassword: defineAction({
    description:
      "Sets the teacher dashboard password the first time the teacher opens the records view; fails if one is already set.",
    request: z.object({
      password: z.string().trim().min(4, "密碼至少 4 個字元").max(64),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const existing = await db
        .select({ id: schema.teacherSettings.id })
        .from(schema.teacherSettings)
        .where(eq(schema.teacherSettings.id, 1))
        .limit(1);
      if (existing.length > 0) {
        throw new Error("老師密碼已經設定過了，請直接輸入密碼登入。");
      }
      await db.insert(schema.teacherSettings).values({
        id: 1,
        passwordHash: await hashPassword(args.password),
      });
      return { ok: true };
    },
  }),

  saveAnswer: defineAction({
    description:
      "Saves one answered question (correct/wrong, hints used, stars, seconds, score) for a student signed in with a school Google account.",
    request: z.object({
      studentName: z.string().trim().min(1).max(40),
      studentClass: z.string().trim().min(1).max(20),
      email: z
        .string()
        .trim()
        .toLowerCase()
        .max(120)
        .refine((v) => v.endsWith(SCHOOL_DOMAIN), {
          message: `只能使用學校 Google 帳號（${SCHOOL_DOMAIN}）`,
        }),
      levelIndex: z.number().int().min(0).max(5),
      levelName: z.string().trim().min(1).max(40),
      questionIndex: z.number().int().min(0).max(2),
      questionText: z.string().trim().min(1).max(300),
      correct: z.boolean(),
      hintsUsed: z.number().int().min(0).max(3),
      stars: z.number().int().min(0).max(3),
      seconds: z.number().int().min(0).max(3600),
      score: z.number().int().min(0).max(100),
    }),
    response: z.object({ ok: z.literal(true), id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const inserted = await db
        .insert(schema.answerRecords)
        .values({
          studentName: args.studentName,
          studentClass: args.studentClass,
          email: args.email,
          levelIndex: args.levelIndex,
          levelName: args.levelName,
          questionIndex: args.questionIndex,
          questionText: args.questionText,
          correct: args.correct ? 1 : 0,
          hintsUsed: args.hintsUsed,
          stars: args.stars,
          seconds: args.seconds,
          score: args.score,
          synced: 0,
        })
        .returning({ id: schema.answerRecords.id });
      const row = inserted[0];
      return { ok: true as const, id: row?.id ?? 0 };
    },
  }),

  listRecords: defineAction({
    description:
      "Returns all student answer records for the teacher dashboard; requires the teacher password.",
    request: z.object({ password: z.string().min(1).max(64) }),
    response: z.object({
      ok: z.boolean(),
      records: z.array(recordShape),
      unsyncedCount: z.number(),
    }),
    async handler(ctx, args) {
      if (!(await teacherPasswordOk(ctx, args.password))) {
        return { ok: false, records: [], unsyncedCount: 0 };
      }
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.answerRecords)
        .orderBy(asc(schema.answerRecords.id));
      return {
        ok: true,
        records: rows.map((r) => ({
          id: r.id,
          studentName: r.studentName,
          studentClass: r.studentClass,
          email: r.email,
          levelIndex: r.levelIndex,
          levelName: r.levelName,
          questionIndex: r.questionIndex,
          questionText: r.questionText,
          correct: r.correct === 1,
          hintsUsed: r.hintsUsed,
          stars: r.stars,
          seconds: r.seconds,
          score: r.score,
          synced: r.synced === 1,
          answeredAt: r.answeredAt.toISOString(),
        })),
        unsyncedCount: rows.filter((r) => r.synced !== 1).length,
      };
    },
  }),

  syncToSheet: defineAction({
    description:
      "Appends every not-yet-synced answer record to the teacher's Google Sheet 數學島作答紀錄 and marks them synced; requires the teacher password (empty password allowed for the automatic sync right after a student finishes).",
    request: z.object({
      password: z.string().max(64),
      auto: z.boolean().default(false),
    }),
    response: z.object({
      ok: z.boolean(),
      started: z.boolean(),
      pending: z.number(),
      message: z.string(),
    }),
    privileged: [Privileged.appendSheetRows],
    async handler(ctx, args) {
      if (!args.auto && !(await teacherPasswordOk(ctx, args.password))) {
        return { ok: false, started: false, pending: 0, message: "老師密碼不正確。" };
      }
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.answerRecords)
        .orderBy(asc(schema.answerRecords.id));
      const pending = rows.filter((r) => r.synced !== 1);
      if (pending.length === 0) {
        return { ok: true, started: false, pending: 0, message: "所有紀錄都已經同步到試算表了。" };
      }
      const values = pending.map((r) => [
        formatTaipeiTime(r.answeredAt),
        r.studentName,
        r.studentClass,
        r.email,
        r.levelName,
        `第 ${r.questionIndex + 1} 題：${r.questionText}`,
        r.correct === 1 ? "答對" : "答錯",
        r.hintsUsed,
        r.stars,
        r.seconds,
        r.score,
      ]);
      let result: { ok: boolean; error: string };
      try {
        result = await ctx.executePrivileged(Privileged.appendSheetRows, { values });
      } catch {
        return {
          ok: false,
          started: false,
          pending: pending.length,
          message: "同步失敗，紀錄仍安全保存在遊戲資料庫中，請稍後再試。",
        };
      }
      if (!result.ok) {
        return {
          ok: false,
          started: false,
          pending: pending.length,
          message: "同步到試算表失敗，紀錄仍安全保存在遊戲資料庫中，請稍後再試。",
        };
      }
      for (const r of pending) {
        await db
          .update(schema.answerRecords)
          .set({ synced: 1 })
          .where(eq(schema.answerRecords.id, r.id));
      }
      return {
        ok: true,
        started: true,
        pending: pending.length,
        message: `已把 ${pending.length} 筆紀錄同步到試算表「數學島作答紀錄」。`,
      };
    },
  }),
} satisfies ActionsModule;
