// Drizzle schema for 數學島登入紀錄版.
//
// answer_records: one row per answered question (the system of record for the
// teacher dashboard; rows are also appended to the teacher's Google Sheet).
// teacher_settings: a single row (id = 1) holding the SHA-256 hash of the
// teacher password, set by the teacher on first use.

import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const answerRecords = sqliteTable("answer_records", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  studentName: text("student_name").notNull(),
  studentClass: text("student_class").notNull(),
  email: text("email").notNull(),
  levelIndex: integer("level_index").notNull(),
  levelName: text("level_name").notNull(),
  questionIndex: integer("question_index").notNull(),
  questionText: text("question_text").notNull(),
  correct: integer("correct").notNull(), // 1 = correct, 0 = wrong
  hintsUsed: integer("hints_used").notNull(),
  stars: integer("stars").notNull(),
  seconds: integer("seconds").notNull(),
  score: integer("score").notNull(),
  synced: integer("synced").notNull().default(0), // 1 once appended to the Google Sheet
  answeredAt: integer("answered_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const teacherSettings = sqliteTable("teacher_settings", {
  id: integer("id").primaryKey(),
  passwordHash: text("password_hash").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});
