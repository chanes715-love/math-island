DROP TABLE entries;
--> statement-breakpoint
DROP TABLE entry_details;
--> statement-breakpoint
CREATE TABLE answer_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_name TEXT NOT NULL,
  student_class TEXT NOT NULL,
  email TEXT NOT NULL,
  level_index INTEGER NOT NULL,
  level_name TEXT NOT NULL,
  question_index INTEGER NOT NULL,
  question_text TEXT NOT NULL,
  correct INTEGER NOT NULL,
  hints_used INTEGER NOT NULL,
  stars INTEGER NOT NULL,
  seconds INTEGER NOT NULL,
  score INTEGER NOT NULL,
  synced INTEGER NOT NULL DEFAULT 0,
  answered_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE teacher_settings (
  id INTEGER PRIMARY KEY,
  password_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
