import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";
import { LEVELS, TOTAL_QUESTIONS } from "./questions";

const FIELDS = actionFields<typeof Actions>();

type Student = { name: string; className: string; email: string };
type AnswerState = { correct: boolean; hints: number; stars: number; seconds: number; score: number };
type Screen =
  | { kind: "login" }
  | { kind: "map" }
  | { kind: "play"; level: number; question: number }
  | { kind: "levelDone"; level: number }
  | { kind: "summary" }
  | { kind: "teacherGate" }
  | { kind: "teacher" };

const DOMAIN = "@dns.chanes.tc.edu.tw";

function starsFor(correct: boolean, hints: number): number {
  if (!correct) return 1;
  if (hints === 0) return 3;
  if (hints === 1) return 2;
  return 1;
}

function StarRow({ count, size = "text-xl" }: { count: number; size?: string }) {
  return (
    <span className={size} aria-label={`${count} 顆星`}>
      {[1, 2, 3].map((i) => (
        <span key={i} className={i <= count ? "" : "opacity-25"}>
          ⭐
        </span>
      ))}
    </span>
  );
}

export function App() {
  const queryClient = useQueryClient();
  const [screen, setScreen] = useState<Screen>({ kind: "login" });
  const [student, setStudent] = useState<Student | null>(null);
  const [answers, setAnswers] = useState<Record<string, AnswerState>>({});
  const [teacherPassword, setTeacherPassword] = useState("");
  const [syncNote, setSyncNote] = useState("");

  const saveAnswer = useMutation({
    mutationFn: (args: Parameters<typeof api.saveAnswer>[0]) => api.saveAnswer(args),
    onError: () => {},
  });
  const autoSync = useMutation({
    mutationFn: () => api.syncToSheet({ password: "", auto: true }),
    onSuccess: (r) => {
      if (r.ok && r.pending > 0) setSyncNote("作答紀錄已同步到老師的「數學島作答紀錄」試算表。");
    },
    onError: () => {},
  });

  const totalStars = useMemo(
    () => Object.values(answers).reduce((n, a) => n + a.stars, 0),
    [answers],
  );
  const answeredCount = Object.keys(answers).length;
  const completedLevels = useMemo(() => {
    const done = new Set<number>();
    for (const key of Object.keys(answers)) {
      const levelIdx = Number(key.split("-")[0]);
      const count = LEVELS[levelIdx]?.questions.filter(
        (_, qi) => answers[`${levelIdx}-${qi}`],
      ).length;
      if (count === LEVELS[levelIdx]?.questions.length) done.add(levelIdx);
    }
    return done;
  }, [answers]);

  const recordAnswer = (levelIdx: number, qIdx: number, state: AnswerState) => {
    const level = LEVELS[levelIdx];
    const question = level?.questions[qIdx];
    if (!student || !level || !question) return;
    setAnswers((prev) => ({ ...prev, [`${levelIdx}-${qIdx}`]: state }));
    saveAnswer.mutate({
      studentName: student.name,
      studentClass: student.className,
      email: student.email,
      levelIndex: levelIdx,
      levelName: level.name,
      questionIndex: qIdx,
      questionText: question.text,
      correct: state.correct,
      hintsUsed: state.hints,
      stars: state.stars,
      seconds: state.seconds,
      score: state.score,
    });
  };

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <main className="mx-auto w-full max-w-3xl px-4 pb-10">
        {screen.kind === "login" && (
          <LoginScreen
            onStart={(s) => {
              setStudent(s);
              setScreen({ kind: "map" });
            }}
            onTeacher={() => setScreen({ kind: "teacherGate" })}
          />
        )}

        {screen.kind !== "login" && screen.kind !== "teacherGate" && screen.kind !== "teacher" && student && (
          <header className="flex flex-wrap items-center gap-x-4 gap-y-1 py-4">
            <p className="font-display text-lg font-bold">
              {student.name}（{student.className}）
            </p>
            <p className="text-sm text-[var(--dim)]">
              已答 {answeredCount} / {TOTAL_QUESTIONS} 題
            </p>
            <p className="text-sm">
              <StarRow count={Math.min(3, totalStars)} size="text-base" /> 共 {totalStars} 顆星
            </p>
            <button
              type="button"
              className="ml-auto min-h-9 rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 text-sm"
              onClick={() => setScreen({ kind: "teacherGate" })}
            >
              老師看紀錄
            </button>
          </header>
        )}

        {screen.kind === "map" && (
          <MapScreen
            completedLevels={completedLevels}
            answers={answers}
            onPick={(level) => setScreen({ kind: "play", level, question: 0 })}
            onSummary={() => setScreen({ kind: "summary" })}
            allDone={answeredCount >= TOTAL_QUESTIONS}
          />
        )}

        {screen.kind === "play" && (
          <PlayScreen
            key={`${screen.level}-${screen.question}`}
            levelIdx={screen.level}
            qIdx={screen.question}
            existing={answers[`${screen.level}-${screen.question}`]}
            onDone={(state) => {
              recordAnswer(screen.level, screen.question, state);
              const level = LEVELS[screen.level];
              if (level && screen.question + 1 < level.questions.length) {
                setScreen({ kind: "play", level: screen.level, question: screen.question + 1 });
              } else {
                setScreen({ kind: "levelDone", level: screen.level });
              }
            }}
            onBack={() => setScreen({ kind: "map" })}
          />
        )}

        {screen.kind === "levelDone" && (
          <LevelDoneScreen
            levelIdx={screen.level}
            answers={answers}
            isLast={screen.level === LEVELS.length - 1}
            onNext={() => {
              if (screen.level === LEVELS.length - 1 || answeredCount >= TOTAL_QUESTIONS) {
                autoSync.mutate();
                setScreen({ kind: "summary" });
              } else {
                setScreen({ kind: "play", level: screen.level + 1, question: 0 });
              }
            }}
            onMap={() => setScreen({ kind: "map" })}
          />
        )}

        {screen.kind === "summary" && student && (
          <SummaryScreen
            student={student}
            answers={answers}
            syncNote={syncNote}
            onMap={() => setScreen({ kind: "map" })}
            onRestart={() => {
              setAnswers({});
              setScreen({ kind: "map" });
            }}
          />
        )}

        {screen.kind === "teacherGate" && (
          <TeacherGate
            onUnlock={(pw) => {
              setTeacherPassword(pw);
              setScreen({ kind: "teacher" });
            }}
            onBack={() => setScreen(student ? { kind: "map" } : { kind: "login" })}
          />
        )}

        {screen.kind === "teacher" && (
          <TeacherDashboard
            password={teacherPassword}
            onExit={() => {
              setTeacherPassword("");
              queryClient.removeQueries({ queryKey: ["records"] });
              setScreen(student ? { kind: "map" } : { kind: "login" });
            }}
          />
        )}
      </main>
    </div>
  );
}

/* ---------------- Login ---------------- */

function LoginScreen({
  onStart,
  onTeacher,
}: {
  onStart: (s: Student) => void;
  onTeacher: () => void;
}) {
  const [name, setName] = useState("");
  const [className, setClassName] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedEmail = email.trim().toLowerCase();
    if (!name.trim()) return setError("請輸入你的姓名。");
    if (!className.trim()) return setError("請輸入你的班級，例如：六年甲班。");
    if (!trimmedEmail.endsWith(DOMAIN)) {
      return setError(`請使用學校 Google 帳號，帳號結尾要是 ${DOMAIN}。`);
    }
    setError("");
    onStart({ name: name.trim(), className: className.trim(), email: trimmedEmail });
  };

  const inputCls =
    "w-full rounded-xl border border-[var(--border)] bg-white/80 px-4 py-3 text-base text-[#17323a] placeholder:text-[#8aa39d]";

  return (
    <div className="pt-6">
      <div
        className="relative overflow-hidden rounded-[28px] px-5 pb-8 pt-10 text-center"
        style={{ background: "linear-gradient(180deg,#0e5f6b 0%,#12808c 55%,#3d9e8f 100%)" }}
      >
        <div className="pointer-events-none absolute -left-6 top-8 text-5xl opacity-40">🌴</div>
        <div className="pointer-events-none absolute -right-4 top-16 text-4xl opacity-40">⛵</div>
        <div className="pointer-events-none absolute bottom-4 left-10 text-3xl opacity-30">🐚</div>
        <h1 className="font-display text-4xl font-black tracking-wide text-[#fff7e0]">
          畢業大冒險・數學島
        </h1>
        <p className="mt-3 text-base text-[#e6f4ef]">
          6 座島、18 道關卡，用你學過的數學，一路闖到畢業！
        </p>
        <div className="mt-5 flex justify-center gap-2 text-2xl" aria-hidden>
          {LEVELS.map((l) => (
            <span key={l.name}>{l.emoji}</span>
          ))}
        </div>
      </div>

      <form
        onSubmit={submit}
        className="mt-5 rounded-[24px] border border-[var(--border)] bg-[var(--surface)] p-5 shadow-sm"
      >
        <h2 className="font-display text-xl font-bold">用學校 Google 帳號登入</h2>
        <p className="mt-1 text-sm text-[var(--dim)]">
          輸入你的學校 Google 帳號（結尾是 {DOMAIN}），作答紀錄會存到老師的試算表。
        </p>
        <div className="mt-4 space-y-3">
          <div>
            <label htmlFor="login-name" className="mb-1 block text-sm font-medium">
              姓名
            </label>
            <input
              id="login-name"
              {...FIELDS.saveAnswer.studentName}
              className={inputCls}
              placeholder="例如：王小明"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="login-class" className="mb-1 block text-sm font-medium">
              班級
            </label>
            <input
              id="login-class"
              {...FIELDS.saveAnswer.studentClass}
              className={inputCls}
              placeholder="例如：六年甲班"
              value={className}
              onChange={(e) => setClassName(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="login-email" className="mb-1 block text-sm font-medium">
              學校 Google 帳號
            </label>
            <input
              id="login-email"
              {...FIELDS.saveAnswer.email}
              className={inputCls}
              placeholder={`例如：s12345${DOMAIN}`}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
        </div>
        {error && (
          <p role="alert" className="mt-3 rounded-xl bg-[#fdeceb] px-3 py-2 text-sm text-[#a3271b]">
            {error}
          </p>
        )}
        <button
          type="submit"
          className="font-display mt-5 w-full rounded-full bg-[#ff6b4a] py-3 text-lg font-bold text-white shadow"
        >
          登入，開始冒險！
        </button>
        <button
          type="button"
          onClick={onTeacher}
          className="mt-3 w-full rounded-full border border-[var(--border)] py-2.5 text-sm"
        >
          我是老師，看全班紀錄
        </button>
      </form>
    </div>
  );
}

/* ---------------- Map ---------------- */

function MapScreen({
  completedLevels,
  answers,
  onPick,
  onSummary,
  allDone,
}: {
  completedLevels: Set<number>;
  answers: Record<string, AnswerState>;
  onPick: (level: number) => void;
  onSummary: () => void;
  allDone: boolean;
}) {
  return (
    <section>
      <div
        className="relative overflow-hidden rounded-[28px] px-4 py-6"
        style={{ background: "linear-gradient(180deg,#0d6e7d 0%,#15919b 60%,#3aa78f 100%)" }}
      >
        <p className="font-display text-center text-lg font-bold text-[#fff7e0]">
          選一座島，開始闖關！
        </p>
        <div className="relative mx-auto mt-4 grid max-w-md grid-cols-2 gap-x-6 gap-y-5">
          <svg
            className="pointer-events-none absolute inset-0 h-full w-full"
            viewBox="0 0 100 150"
            preserveAspectRatio="none"
            aria-hidden
          >
            <path
              d="M25,12 C60,25 40,45 75,55 C40,70 60,90 25,100 C55,112 45,128 70,140"
              fill="none"
              stroke="#fff7e0"
              strokeWidth="1.6"
              strokeDasharray="4 4"
              opacity="0.7"
            />
          </svg>
          {LEVELS.map((level, i) => {
            const done = completedLevels.has(i);
            const stars = level.questions.reduce(
              (n, _, qi) => n + (answers[`${i}-${qi}`]?.stars ?? 0),
              0,
            );
            return (
              <button
                key={level.name}
                type="button"
                onClick={() => onPick(i)}
                className="relative z-10 flex flex-col items-center rounded-[22px] px-3 py-4 text-center shadow-md"
                style={{ background: done ? "#ffe9a8" : "#f7ead2" }}
                aria-label={`第 ${i + 1} 關 ${level.name}${done ? "（已完成）" : ""}`}
              >
                <span className="text-4xl">{level.emoji}</span>
                <span className="font-display mt-1 text-base font-bold text-[#17323a]">
                  {level.name}
                </span>
                <span className="text-xs text-[#5d7370]">
                  {done ? `完成！${stars} 顆星` : "3 題挑戰"}
                </span>
              </button>
            );
          })}
        </div>
      </div>
      {allDone && (
        <button
          type="button"
          onClick={onSummary}
          className="font-display mt-4 w-full rounded-full bg-[#ff6b4a] py-3 text-lg font-bold text-white shadow"
        >
          🏆 全部完成！看我的成績總覽
        </button>
      )}
    </section>
  );
}

/* ---------------- Play ---------------- */

function PlayScreen({
  levelIdx,
  qIdx,
  existing,
  onDone,
  onBack,
}: {
  levelIdx: number;
  qIdx: number;
  existing?: AnswerState;
  onDone: (state: AnswerState) => void;
  onBack: () => void;
}) {
  const level = LEVELS[levelIdx];
  const question = level?.questions[qIdx];
  const [selected, setSelected] = useState<number | null>(null);
  const [hintsShown, setHintsShown] = useState(0);
  const [attempts, setAttempts] = useState(0);
  const [feedback, setFeedback] = useState("");
  const startRef = useRef<number>(Date.now());

  useEffect(() => {
    startRef.current = Date.now();
  }, [levelIdx, qIdx]);

  if (!level || !question) return null;

  const submit = () => {
    if (selected === null) {
      setFeedback("先選一個答案，再按送出喔！");
      return;
    }
    const seconds = Math.max(1, Math.round((Date.now() - startRef.current) / 1000));
    if (selected === question.answer) {
      const hints = Math.min(3, hintsShown);
      const stars = attempts > 0 ? Math.min(starsFor(true, hints), 2) : starsFor(true, hints);
      onDone({
        correct: true,
        hints,
        stars,
        seconds,
        score: stars * 30 + (hints === 0 && attempts === 0 ? 10 : 0),
      });
    } else if (attempts === 0) {
      setAttempts(1);
      setFeedback("差一點！再想想，可以看一個提示再試一次。");
    } else {
      const hints = Math.min(3, hintsShown);
      onDone({ correct: false, hints, stars: 1, seconds, score: 10 });
    }
  };

  return (
    <section className="rounded-[24px] border border-[var(--border)] bg-[var(--surface)] p-5 shadow-sm">
      <div className="flex items-center gap-3">
        <span
          className="flex h-12 w-12 items-center justify-center rounded-2xl text-2xl"
          style={{ background: level.color }}
          aria-hidden
        >
          {level.emoji}
        </span>
        <div>
          <h2 className="font-display text-xl font-bold">
            {level.name}・第 {qIdx + 1} 題
          </h2>
          <p className="text-sm text-[var(--dim)]">{level.intro}</p>
        </div>
        <button
          type="button"
          onClick={onBack}
          className="ml-auto shrink-0 rounded-full border border-[var(--border)] px-3 py-1.5 text-sm"
        >
          回地圖
        </button>
      </div>

      <div className="mt-4 flex gap-1.5" aria-hidden>
        {level.questions.map((_, i) => (
          <span
            key={i}
            className="h-2 flex-1 rounded-full"
            style={{ background: i <= qIdx ? level.color : "var(--border)" }}
          />
        ))}
      </div>

      <p className="mt-5 text-lg font-medium leading-relaxed">{question.text}</p>

      <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
        {question.options.map((opt, i) => (
          <button
            key={i}
            type="button"
            onClick={() => setSelected(i)}
            aria-pressed={selected === i}
            className="min-h-12 rounded-2xl border-2 px-4 py-3 text-left text-base"
            style={{
              borderColor: selected === i ? level.color : "var(--border)",
              background: selected === i ? "rgba(14,95,107,0.08)" : "transparent",
            }}
          >
            <span className="font-display mr-2 font-bold">{["A", "B", "C", "D"][i]}</span>
            {opt}
          </button>
        ))}
      </div>

      {feedback && (
        <p role="status" className="mt-3 rounded-xl bg-[#fff3d6] px-3 py-2 text-sm text-[#7a5200]">
          {feedback}
        </p>
      )}
      {existing && (
        <p className="mt-3 text-sm text-[var(--dim)]">
          這題你之前{existing.correct ? "答對了" : "答錯了"}，得到 {existing.stars} 顆星。再玩一次會更新紀錄。
        </p>
      )}

      <div className="mt-4 space-y-2">
        {question.hints.slice(0, hintsShown).map((hint, i) => (
          <p key={i} className="rounded-xl bg-[var(--bg)] px-3 py-2 text-sm">
            💡 提示 {i + 1}：{hint}
          </p>
        ))}
      </div>

      <div className="mt-5 flex flex-wrap gap-2.5">
        <button
          type="button"
          onClick={submit}
          className="font-display flex-1 rounded-full py-3 text-lg font-bold text-white shadow"
          style={{ background: level.color, minWidth: 140 }}
        >
          送出答案
        </button>
        <button
          type="button"
          disabled={hintsShown >= 3}
          onClick={() => setHintsShown((n) => Math.min(3, n + 1))}
          className="flex-1 rounded-full border border-[var(--border)] py-3 text-base disabled:opacity-40"
          style={{ minWidth: 140 }}
        >
          看提示（已看 {hintsShown} / 3）
        </button>
      </div>
      <p className="mt-2 text-center text-xs text-[var(--dim)]">
        提示看得越少，星星越多：不用提示答對 3 顆星，用 1 個提示 2 顆星。
      </p>
    </section>
  );
}

/* ---------------- Level done / summary ---------------- */

function LevelDoneScreen({
  levelIdx,
  answers,
  isLast,
  onNext,
  onMap,
}: {
  levelIdx: number;
  answers: Record<string, AnswerState>;
  isLast: boolean;
  onNext: () => void;
  onMap: () => void;
}) {
  const level = LEVELS[levelIdx];
  if (!level) return null;
  const stars = level.questions.reduce((n, _, qi) => n + (answers[`${levelIdx}-${qi}`]?.stars ?? 0), 0);
  const correct = level.questions.filter((_, qi) => answers[`${levelIdx}-${qi}`]?.correct).length;
  return (
    <section className="rounded-[24px] border border-[var(--border)] bg-[var(--surface)] p-6 text-center shadow-sm">
      <div className="text-5xl">{level.emoji}</div>
      <h2 className="font-display mt-2 text-2xl font-black">{level.name} 完成！</h2>
      <p className="mt-2">
        答對 {correct} / {level.questions.length} 題
      </p>
      <div className="mt-1">
        <StarRow count={Math.min(3, Math.round(stars / level.questions.length))} size="text-3xl" />
      </div>
      <p className="mt-1 text-sm text-[var(--dim)]">這一關共得到 {stars} 顆星，作答紀錄已儲存。</p>
      <div className="mt-5 flex flex-col gap-2.5 sm:flex-row">
        <button
          type="button"
          onClick={onNext}
          className="font-display flex-1 rounded-full bg-[#ff6b4a] py-3 text-lg font-bold text-white shadow"
        >
          {isLast ? "看成績總覽 🏆" : "前往下一座島 →"}
        </button>
        <button
          type="button"
          onClick={onMap}
          className="flex-1 rounded-full border border-[var(--border)] py-3"
        >
          回地圖選島
        </button>
      </div>
    </section>
  );
}

function SummaryScreen({
  student,
  answers,
  syncNote,
  onMap,
  onRestart,
}: {
  student: Student;
  answers: Record<string, AnswerState>;
  syncNote: string;
  onMap: () => void;
  onRestart: () => void;
}) {
  const rows = LEVELS.map((level, li) => {
    const qs = level.questions.map((_, qi) => answers[`${li}-${qi}`]);
    return {
      level,
      answered: qs.filter(Boolean).length,
      correct: qs.filter((a) => a?.correct).length,
      stars: qs.reduce((n, a) => n + (a?.stars ?? 0), 0),
      seconds: qs.reduce((n, a) => n + (a?.seconds ?? 0), 0),
    };
  });
  const totalCorrect = rows.reduce((n, r) => n + r.correct, 0);
  const totalStars = rows.reduce((n, r) => n + r.stars, 0);
  const totalSeconds = rows.reduce((n, r) => n + r.seconds, 0);
  return (
    <section className="rounded-[24px] border border-[var(--border)] bg-[var(--surface)] p-6 shadow-sm">
      <h2 className="font-display text-center text-2xl font-black">
        🎓 {student.name} 的成績總覽
      </h2>
      <p className="mt-2 text-center text-sm text-[var(--dim)]">
        {student.className}・{student.email}
      </p>
      <div className="mt-4 grid grid-cols-3 gap-2 text-center">
        <div className="rounded-2xl bg-[var(--bg)] py-3">
          <p className="font-display text-2xl font-black">{totalCorrect}/{TOTAL_QUESTIONS}</p>
          <p className="text-xs text-[var(--dim)]">答對題數</p>
        </div>
        <div className="rounded-2xl bg-[var(--bg)] py-3">
          <p className="font-display text-2xl font-black">{totalStars}</p>
          <p className="text-xs text-[var(--dim)]">總星星</p>
        </div>
        <div className="rounded-2xl bg-[var(--bg)] py-3">
          <p className="font-display text-2xl font-black">
            {Math.floor(totalSeconds / 60)}分{totalSeconds % 60}秒
          </p>
          <p className="text-xs text-[var(--dim)]">總花費時間</p>
        </div>
      </div>
      <ul className="mt-4 space-y-2">
        {rows.map((r, i) => (
          <li
            key={i}
            className="flex items-center gap-3 rounded-2xl border border-[var(--border)] px-4 py-2.5"
          >
            <span className="text-2xl">{r.level.emoji}</span>
            <span className="font-medium">{r.level.name}</span>
            <span className="ml-auto text-sm text-[var(--dim)]">
              {r.answered === 0
                ? "還沒挑戰"
                : `答對 ${r.correct}/${r.level.questions.length}・${r.stars} 顆星・${r.seconds} 秒`}
            </span>
          </li>
        ))}
      </ul>
      {syncNote && (
        <p role="status" className="mt-3 rounded-xl bg-[#e8f5ec] px-3 py-2 text-sm text-[#1e6b3a]">
          {syncNote}
        </p>
      )}
      <div className="mt-5 flex flex-col gap-2.5 sm:flex-row">
        <button
          type="button"
          onClick={onMap}
          className="font-display flex-1 rounded-full bg-[var(--accent)] py-3 font-bold text-[var(--on-accent)]"
        >
          回地圖繼續挑戰
        </button>
        <button
          type="button"
          onClick={onRestart}
          className="flex-1 rounded-full border border-[var(--border)] py-3"
        >
          重新開始
        </button>
      </div>
    </section>
  );
}

/* ---------------- Teacher ---------------- */

function TeacherGate({
  onUnlock,
  onBack,
}: {
  onUnlock: (pw: string) => void;
  onBack: () => void;
}) {
  const status = useQuery({
    queryKey: ["teacherStatus"],
    queryFn: () => api.getTeacherStatus({}),
  });
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [error, setError] = useState("");
  const setPassword = useMutation({
    mutationFn: (password: string) => api.setTeacherPassword({ password }),
    onSuccess: () => onUnlock(pw),
    onError: () => setError("密碼設定失敗，請再試一次。"),
  });
  const check = useMutation({
    mutationFn: (password: string) => api.listRecords({ password }),
    onSuccess: (r) => {
      if (r.ok) onUnlock(pw);
      else setError("密碼不正確，請再輸入一次。");
    },
    onError: () => setError("無法確認密碼，請再試一次。"),
  });

  const passwordSet = status.data?.passwordSet;
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (passwordSet === false) {
      if (pw.length < 4) return setError("密碼至少要 4 個字元。");
      if (pw !== pw2) return setError("兩次輸入的密碼不一樣，請再確認。");
      setPassword.mutate(pw);
    } else {
      if (!pw) return setError("請輸入老師密碼。");
      check.mutate(pw);
    }
  };

  return (
    <section className="mx-auto mt-8 max-w-md rounded-[24px] border border-[var(--border)] bg-[var(--surface)] p-6 shadow-sm">
      <h2 className="font-display text-2xl font-black">🔐 老師專區</h2>
      {status.isPending ? (
        <p className="mt-3 text-sm text-[var(--dim)]">載入中…</p>
      ) : passwordSet === false ? (
        <>
          <p className="mt-2 text-sm leading-relaxed">
            這是第一次使用老師專區，請設定一組密碼。之後看全班作答紀錄，都要先輸入這組密碼，學生就算拿到連結也看不到別人的成績。
          </p>
          <form onSubmit={submit} className="mt-4 space-y-3">
            <div>
              <label htmlFor="teacher-new-pw" className="mb-1 block text-sm font-medium">
                設定老師密碼（至少 4 個字元）
              </label>
              <input
                id="teacher-new-pw"
                {...FIELDS.setTeacherPassword.password}
                type="password"
                className="w-full rounded-xl border border-[var(--border)] bg-white/80 px-4 py-3 text-[#17323a]"
                value={pw}
                onChange={(e) => setPw(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="teacher-new-pw2" className="mb-1 block text-sm font-medium">
                再輸入一次密碼
              </label>
              <input
                id="teacher-new-pw2"
                type="password"
                className="w-full rounded-xl border border-[var(--border)] bg-white/80 px-4 py-3 text-[#17323a]"
                value={pw2}
                onChange={(e) => setPw2(e.target.value)}
              />
            </div>
            {error && (
              <p role="alert" className="rounded-xl bg-[#fdeceb] px-3 py-2 text-sm text-[#a3271b]">
                {error}
              </p>
            )}
            <button
              type="submit"
              disabled={setPassword.isPending}
              className="font-display w-full rounded-full bg-[var(--accent)] py-3 font-bold text-[var(--on-accent)]"
            >
              設定密碼並進入
            </button>
          </form>
        </>
      ) : (
        <>
          <p className="mt-2 text-sm">請輸入老師密碼，查看全班作答紀錄。</p>
          <form onSubmit={submit} className="mt-4 space-y-3">
            <div>
              <label htmlFor="teacher-pw" className="mb-1 block text-sm font-medium">
                老師密碼
              </label>
              <input
                id="teacher-pw"
                {...FIELDS.listRecords.password}
                type="password"
                className="w-full rounded-xl border border-[var(--border)] bg-white/80 px-4 py-3 text-[#17323a]"
                value={pw}
                onChange={(e) => setPw(e.target.value)}
              />
            </div>
            {error && (
              <p role="alert" className="rounded-xl bg-[#fdeceb] px-3 py-2 text-sm text-[#a3271b]">
                {error}
              </p>
            )}
            <button
              type="submit"
              disabled={check.isPending}
              className="font-display w-full rounded-full bg-[var(--accent)] py-3 font-bold text-[var(--on-accent)]"
            >
              進入老師專區
            </button>
          </form>
        </>
      )}
      <button type="button" onClick={onBack} className="mt-4 w-full py-2 text-sm text-[var(--dim)]">
        ← 回上一頁
      </button>
    </section>
  );
}

type RecordsData = ApiResponse<typeof api, "listRecords">;
type RecordRow = RecordsData["records"][number];

function TeacherDashboard({ password, onExit }: { password: string; onExit: () => void }) {
  const queryClient = useQueryClient();
  const records = useQuery({
    queryKey: ["records"],
    queryFn: () => api.listRecords({ password }),
  });
  const [classFilter, setClassFilter] = useState("");
  const [levelFilter, setLevelFilter] = useState(-1);
  const [selectedStudent, setSelectedStudent] = useState<string | null>(null);
  const [syncMsg, setSyncMsg] = useState("");
  const sync = useMutation({
    mutationFn: () => api.syncToSheet({ password, auto: false }),
    onSuccess: (r) => {
      setSyncMsg(r.message);
      queryClient.invalidateQueries({ queryKey: ["records"] });
    },
    onError: () => setSyncMsg("同步失敗，紀錄仍保存在遊戲資料庫中。"),
  });

  const data = records.data;
  const all: RecordRow[] = data?.records ?? [];
  const classes = useMemo(() => Array.from(new Set(all.map((r) => r.studentClass))), [all]);
  const students = useMemo(() => {
    const map = new Map<string, { name: string; className: string; email: string; rows: RecordRow[] }>();
    for (const r of all) {
      const key = r.email;
      const entry = map.get(key) ?? { name: r.studentName, className: r.studentClass, email: r.email, rows: [] };
      entry.rows.push(r);
      map.set(key, entry);
    }
    return Array.from(map.values()).map((s) => ({
      ...s,
      correct: s.rows.filter((r) => r.correct).length,
      stars: s.rows.reduce((n, r) => n + r.stars, 0),
      seconds: s.rows.reduce((n, r) => n + r.seconds, 0),
    }));
  }, [all]);

  const filteredRows = all.filter(
    (r) =>
      (!classFilter || r.studentClass === classFilter) &&
      (levelFilter < 0 || r.levelIndex === levelFilter) &&
      (!selectedStudent || r.email === selectedStudent),
  );

  const exportCsv = () => {
    const header = ["日期時間", "姓名", "班級", "Google帳號", "關卡", "題目", "答對/答錯", "提示次數", "星星", "花費時間(秒)", "總分"];
    const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
    const lines = filteredRows.map((r) =>
      [
        new Date(r.answeredAt).toLocaleString("zh-TW", { timeZone: "Asia/Taipei" }),
        r.studentName,
        r.studentClass,
        r.email,
        r.levelName,
        `第 ${r.questionIndex + 1} 題：${r.questionText}`,
        r.correct ? "答對" : "答錯",
        r.hintsUsed,
        r.stars,
        r.seconds,
        r.score,
      ]
        .map(esc)
        .join(","),
    );
    const blob = new Blob(["\uFEFF" + [header.map(esc).join(","), ...lines].join("\n")], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "數學島作答紀錄.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="pt-5">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="font-display text-2xl font-black">📋 全班作答紀錄</h2>
        <button
          type="button"
          onClick={onExit}
          className="ml-auto rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm"
        >
          離開老師專區
        </button>
      </div>

      {records.isPending && <p className="mt-4 text-sm text-[var(--dim)]">載入紀錄中…</p>}
      {records.error && (
        <p role="alert" className="mt-4 rounded-xl bg-[#fdeceb] px-3 py-2 text-sm text-[#a3271b]">
          紀錄載入失敗，請重新進入老師專區。
        </p>
      )}
      {data && !data.ok && (
        <p role="alert" className="mt-4 rounded-xl bg-[#fdeceb] px-3 py-2 text-sm text-[#a3271b]">
          密碼驗證已失效，請離開後重新輸入密碼。
        </p>
      )}

      {data?.ok && (
        <>
          <div className="mt-4 grid grid-cols-3 gap-2 text-center">
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] py-3">
              <p className="font-display text-2xl font-black">{students.length}</p>
              <p className="text-xs text-[var(--dim)]">作答學生數</p>
            </div>
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] py-3">
              <p className="font-display text-2xl font-black">{all.length}</p>
              <p className="text-xs text-[var(--dim)]">作答紀錄筆數</p>
            </div>
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] py-3">
              <p className="font-display text-2xl font-black">
                {all.length ? Math.round((all.filter((r) => r.correct).length / all.length) * 100) : 0}%
              </p>
              <p className="text-xs text-[var(--dim)]">全班答對率</p>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => sync.mutate()}
              disabled={sync.isPending || data.unsyncedCount === 0}
              className="font-display rounded-full bg-[var(--accent)] px-5 py-2.5 font-bold text-[var(--on-accent)] disabled:opacity-40"
            >
              同步到試算表（{data.unsyncedCount} 筆未同步）
            </button>
            <button
              type="button"
              onClick={exportCsv}
              disabled={filteredRows.length === 0}
              className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-5 py-2.5 disabled:opacity-40"
            >
              匯出 CSV
            </button>
            <button
              type="button"
              onClick={() => queryClient.invalidateQueries({ queryKey: ["records"] })}
              className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-5 py-2.5"
            >
              重新整理
            </button>
          </div>
          {syncMsg && (
            <p role="status" className="mt-2 rounded-xl bg-[#e8f5ec] px-3 py-2 text-sm text-[#1e6b3a]">
              {syncMsg}
            </p>
          )}
          <p className="mt-2 text-sm text-[var(--dim)]">
            同步完成後，每筆紀錄會標示為已同步；還沒同步的紀錄都安全保存在遊戲資料庫裡。
          </p>

          {all.length === 0 ? (
            <p className="mt-6 rounded-2xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-4 py-8 text-center text-[var(--dim)]">
              目前還沒有學生作答紀錄。學生登入並答題後，紀錄會即時出現在這裡。
            </p>
          ) : (
            <>
              <h3 className="font-display mt-6 text-lg font-bold">學生總覽（點一位學生看每題紀錄）</h3>
              <ul className="mt-2 space-y-2">
                {students.map((s) => (
                  <li key={s.email}>
                    <button
                      type="button"
                      onClick={() => setSelectedStudent(selectedStudent === s.email ? null : s.email)}
                      aria-pressed={selectedStudent === s.email}
                      className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl border px-4 py-3 text-left"
                      style={{
                        borderColor: selectedStudent === s.email ? "var(--accent)" : "var(--border)",
                        background: "var(--surface)",
                      }}
                    >
                      <span className="font-display font-bold">
                        {s.name}（{s.className}）
                      </span>
                      <span className="text-sm text-[var(--dim)]">{s.email}</span>
                      <span className="ml-auto text-sm">
                        已答 {s.rows.length} 題・答對 {s.correct} 題・{s.stars} 顆星・共 {s.seconds} 秒
                      </span>
                    </button>
                  </li>
                ))}
              </ul>

              <div className="mt-6 flex flex-wrap gap-2.5">
                <div>
                  <label htmlFor="filter-class" className="mb-1 block text-sm font-medium">
                    依班級篩選
                  </label>
                  <select
                    id="filter-class"
                    className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5"
                    value={classFilter}
                    onChange={(e) => setClassFilter(e.target.value)}
                  >
                    <option value="">全部班級</option>
                    {classes.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="filter-level" className="mb-1 block text-sm font-medium">
                    依關卡篩選
                  </label>
                  <select
                    id="filter-level"
                    className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5"
                    value={levelFilter}
                    onChange={(e) => setLevelFilter(Number(e.target.value))}
                  >
                    <option value={-1}>全部關卡</option>
                    {LEVELS.map((l, i) => (
                      <option key={l.name} value={i}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                </div>
                {selectedStudent && (
                  <button
                    type="button"
                    onClick={() => setSelectedStudent(null)}
                    className="self-end rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 text-sm"
                  >
                    清除學生篩選
                  </button>
                )}
              </div>

              <h3 className="font-display mt-5 text-lg font-bold">
                每題紀錄（{filteredRows.length} 筆）
              </h3>
              <ul className="mt-2 space-y-2">
                {filteredRows
                  .slice()
                  .reverse()
                  .map((r) => (
                    <li
                      key={r.id}
                      className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3"
                    >
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="font-medium">
                          {r.studentName}（{r.studentClass}）
                        </span>
                        <span
                          className="rounded-full px-2.5 py-0.5 text-xs font-bold text-white"
                          style={{ background: r.correct ? "#3d9e63" : "#d64570" }}
                        >
                          {r.correct ? "答對" : "答錯"}
                        </span>
                        <span className="text-sm">
                          <StarRow count={r.stars} size="text-sm" />
                        </span>
                        <span className="ml-auto text-xs text-[var(--dim)]">
                          {new Date(r.answeredAt).toLocaleString("zh-TW", { timeZone: "Asia/Taipei" })}
                          {r.synced ? "・已同步試算表" : "・未同步"}
                        </span>
                      </div>
                      <p className="mt-1 text-sm">
                        {r.levelName} 第 {r.questionIndex + 1} 題：{r.questionText}
                      </p>
                      <p className="mt-0.5 text-sm text-[var(--dim)]">
                        提示 {r.hintsUsed} 次・花費 {r.seconds} 秒・得分 {r.score}・{r.email}
                      </p>
                    </li>
                  ))}
                {filteredRows.length === 0 && (
                  <li className="rounded-2xl border border-dashed border-[var(--border)] px-4 py-6 text-center text-sm text-[var(--dim)]">
                    這個篩選條件下沒有紀錄。
                  </li>
                )}
              </ul>
            </>
          )}
        </>
      )}
    </section>
  );
}
