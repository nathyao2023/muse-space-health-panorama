import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type FormEvent } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim, fileToBase64 } from "@hatch/space-sdk/client";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";

const FIELDS = actionFields<typeof Actions>();

type Dashboard = ApiResponse<typeof api, "getDashboard">;
type Meal = Dashboard["meals"][number];
type HealthDay = Dashboard["healthDays"][number];
type BodyRecord = Dashboard["bodyRecords"][number];
type WeightPoint = Dashboard["weightHistory"][number];
type RecordedDay = Dashboard["recorded"][number];
type MealType = Meal["mealType"];
type Target = Dashboard["target"];
type Template = Dashboard["templates"][number];
type Favorite = Dashboard["favorites"][number];
type Candidate = ApiResponse<typeof api, "estimateTrial">["candidates"][number];

const MEAL_TYPES: MealType[] = ["早餐", "午餐", "晚餐", "加餐", "补剂", "其他"];
const MEAL_ICON: Record<MealType, string> = {
  早餐: "☀", 午餐: "◐", 晚餐: "☾", 加餐: "✦", 补剂: "✚", 其他: "•",
};

function localDate(offsetDays = 0): string {
  // Calendar day is Beijing time (PRD: 按北京时间跨日), regardless of the
  // device timezone the page happens to render in.
  const base = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date());
  return offsetDays === 0 ? base : shiftDate(base, offsetDays);
}
function shiftDate(date: string, delta: number): string {
  const d = new Date(`${date}T00:00:00`);
  d.setDate(d.getDate() + delta);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function fmtDateLabel(date: string): string {
  const d = new Date(`${date}T00:00:00`);
  const week = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"][d.getDay()] ?? "";
  return `${d.getMonth() + 1}月${d.getDate()}日 ${week}`;
}
const num = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
const round1 = (n: number) => Math.round(n * 10) / 10;
function fmtDuration(minutes: number): string {
  const m = Math.round(minutes);
  const h = Math.floor(m / 60);
  const rest = m % 60;
  if (h === 0) return `${rest}分钟`;
  return rest === 0 ? `${h}小时` : `${h}小时${rest}分`;
}
// Intake minus expenditure, named plainly: positive is a surplus (red
// warning), negative is a deficit (green), zero is balanced.
function energyBalance(diff: number): { label: string; value: string; color: string } {
  if (diff > 0) {
    return { label: "热量盈余", value: `+${diff.toLocaleString("zh-CN")} kcal`, color: "var(--surplus)" };
  }
  if (diff < 0) {
    return { label: "热量缺口", value: `${Math.abs(diff).toLocaleString("zh-CN")} kcal`, color: "var(--deficit)" };
  }
  return { label: "热量平衡", value: "0 kcal", color: "var(--dim)" };
}
function newKey(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `k-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}
function shanghaiNow(): { hour: number; minute: number } {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Shanghai", hour: "2-digit", minute: "2-digit", hour12: false,
  }).formatToParts(new Date());
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return { hour: get("hour") % 24, minute: get("minute") };
}
function defaultMealType(isToday: boolean): MealType {
  if (!isToday) return "晚餐";
  const now = shanghaiNow();
  const h = now.hour + now.minute / 60;
  if (h < 10.5) return "早餐";
  if (h < 15) return "午餐";
  if (h < 21.5) return "晚餐";
  return "加餐";
}
function nowTime(): string {
  const now = shanghaiNow();
  return `${String(now.hour).padStart(2, "0")}:${String(now.minute).padStart(2, "0")}`;
}

// Offline queue: meals saved while the network/server is unreachable stay on
// this device with their idempotency key; retrying can never double-record.
type QueuedMeal = {
  clientKey: string; date: string; mealType: MealType; timeLabel: string;
  items: string; kcal: number; protein: number; fat: number; carbs: number;
  note: string;
};
const QUEUE_KEY = "pending-meals-v1";
function loadQueue(): QueuedMeal[] {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as QueuedMeal[]) : [];
  } catch { return []; }
}
function saveQueue(q: QueuedMeal[]) {
  try { localStorage.setItem(QUEUE_KEY, JSON.stringify(q)); } catch { /* ignore */ }
}

function CalendarIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" aria-hidden>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M3 10h18M8 3v4M16 3v4" />
    </svg>
  );
}
function RefreshIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M21 12a9 9 0 1 1-2.64-6.36" />
      <path d="M21 3v6h-6" />
    </svg>
  );
}

type Toast = { msg: string; undoLabel?: string; onUndo?: () => void };
type MealFormState = {
  mode: "add" | "edit" | "correct";
  meal: Meal | null;
  presetType?: MealType;
} | null;

export function App() {
  const queryClient = useQueryClient();
  const today = localDate();
  const [date, setDate] = useState(today);
  const [mealForm, setMealForm] = useState<MealFormState>(null);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [bodyForm, setBodyForm] = useState<BodyRecord | "new" | null>(null);
  const [targetOpen, setTargetOpen] = useState(false);
  const [trialType, setTrialType] = useState<MealType | null>(null);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [copySource, setCopySource] = useState<Meal | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [queue, setQueue] = useState<QueuedMeal[]>(loadQueue);
  const [queueOpen, setQueueOpen] = useState(false);
  const [bodyExpanded, setBodyExpanded] = useState(false);
  const [suggestDismissed, setSuggestDismissed] = useState(false);
  const flushing = useRef(false);

  const dash = useQuery({
    queryKey: ["dashboard", date],
    queryFn: () => api.getDashboard({ date }),
    // No idle polling / focus refetch / auto-sync on open (the user ).
    // Only while a sync he started is pending do we poll, so saves show as
    // they land; it stops by itself when the sync finishes.
    refetchInterval: (query) => (query.state.data?.syncPending ? 3_000 : false),
    refetchOnWindowFocus: false,
    staleTime: 0,
    placeholderData: keepPreviousData,
  });
  const invalidate = useCallback(
    () => queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
    [queryClient],
  );
  const showToast = useCallback((t: Toast) => setToast(t), []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.onUndo ? 9000 : 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const sync = useMutation({
    mutationFn: () => api.syncFromLog({ scope: "quick" }),
    onSuccess: (r) => { showToast({ msg: r.message }); invalidate(); },
    onError: () => showToast({ msg: "同步没能启动，记录仍可查看和编辑，稍后再试" }),
  });
  const syncPending = dash.data?.syncPending ?? false;
  const syncing = syncPending || sync.isPending;
  const refresh = () => {
    void dash.refetch();
    void flushQueue();
    if (!syncing) sync.mutate();
  };
  const prevSync = useRef<{ pending: boolean; lastSyncAt: string | null }>({
    pending: false, lastSyncAt: null,
  });
  useEffect(() => {
    const prev = prevSync.current;
    const lastSyncAt = dash.data?.lastSyncAt ?? null;
    if (prev.pending && !syncPending) {
      showToast({
        msg: lastSyncAt && lastSyncAt !== prev.lastSyncAt
          ? "已刷新到最新记录"
          : "这次同步还没完成，饮食记录不受影响，可再点一次「刷新」",
      });
    }
    prevSync.current = { pending: syncPending, lastSyncAt: lastSyncAt ?? prev.lastSyncAt };
  }, [syncPending, dash.data?.lastSyncAt, showToast]);

  const flushQueue = useCallback(async () => {
    if (flushing.current) return;
    const current = loadQueue();
    if (current.length === 0) return;
    flushing.current = true;
    const remaining: QueuedMeal[] = [];
    let sent = 0;
    for (const q of current) {
      try {
        // Same clientKey as the failed first save: the server dedupes on it,
        // so a retry after a lost response can never double-record.
        await api.addMeal(q);
        sent++;
      } catch { remaining.push(q); }
    }
    // Keep anything queued while this flush was in flight.
    const attempted = new Set(current.map((q) => q.clientKey));
    const merged = [
      ...remaining,
      ...loadQueue().filter((q) => !attempted.has(q.clientKey)),
    ];
    saveQueue(merged);
    setQueue(merged);
    flushing.current = false;
    if (sent > 0) {
      showToast({ msg: `待同步的 ${sent} 餐已保存` });
      invalidate();
    }
  }, [invalidate, showToast]);
  // Reopening the page retries the queue once.
  useEffect(() => { void flushQueue(); }, [flushQueue]);
  // While the page stays open, recovering connectivity retries it too: the
  // `online` event fires the moment the network returns, and a slow timer
  // covers the case where the network is up but the server was unreachable
  // (no `online` event then). The timer runs only while meals are queued
  // and never refetches the dashboard unless a queued meal actually saved,
  // so an idle open page still does not refresh itself.
  useEffect(() => {
    const onOnline = () => { void flushQueue(); };
    window.addEventListener("online", onOnline);
    const timer = queue.length > 0
      ? window.setInterval(() => {
          if (navigator.onLine) void flushQueue();
        }, 30_000)
      : undefined;
    return () => {
      window.removeEventListener("online", onOnline);
      if (timer !== undefined) window.clearInterval(timer);
    };
  }, [flushQueue, queue.length]);

  const queueMeal = useCallback((q: QueuedMeal) => {
    const next = [...loadQueue().filter((x) => x.clientKey !== q.clientKey), q];
    saveQueue(next);
    setQueue(next);
  }, []);

  const delBody = useMutation({
    mutationFn: (id: number) => api.deleteBodyRecord({ id }),
    onSuccess: () => { showToast({ msg: "已删除这条身体记录" }); invalidate(); },
    onError: () => showToast({ msg: "删除失败，稍后再试" }),
  });
  const openBodyForm = useCallback(() => setBodyForm("new"), []);
  const editBodyRecord = useCallback((r: BodyRecord) => setBodyForm(r), []);
  const deleteBodyRecord = useCallback((id: number) => delBody.mutate(id), [delBody]);

  const deleteMeal = useCallback(async (meal: Meal) => {
    try {
      const r = await api.deleteMeal({ id: meal.id });
      invalidate();
      const snap = r.meal ?? meal;
      showToast({
        msg: `已删除${meal.mealType}`,
        undoLabel: "撤销",
        onUndo: () => {
          void api.addMeal({
            date: snap.date, mealType: snap.mealType, timeLabel: snap.timeLabel,
            items: snap.items, kcal: snap.kcal, protein: snap.protein,
            fat: snap.fat, carbs: snap.carbs, note: snap.note,
            clientKey: newKey(), estimateLow: snap.estimateLow,
            estimateHigh: snap.estimateHigh, uncertainty: snap.uncertainty,
            pendingEstimate: snap.pendingEstimate, correctionNote: snap.correctionNote,
          }).then(() => { showToast({ msg: "已恢复这一餐" }); invalidate(); });
        },
      });
    } catch { showToast({ msg: "删除失败，稍后再试" }); }
  }, [invalidate, showToast]);

  const data = dash.data;
  const isToday = date === today;
  const totals = data?.totals ?? { kcal: 0, protein: 0, fat: 0, carbs: 0 };
  const target = data?.target;
  const recordedTypes = new Set((data?.meals ?? []).map((m) => m.mealType));
  const nextMeal: MealType | null = !isToday ? null
    : !recordedTypes.has("早餐") && shanghaiNow().hour < 11 ? "早餐"
    : !recordedTypes.has("午餐") && shanghaiNow().hour < 16 ? "午餐"
    : !recordedTypes.has("晚餐") ? "晚餐"
    : null;
  const scenarioLabel = !isToday ? "补记当天"
    : nextMeal ? `试算${nextMeal}` : "查看今日总结";
  const runScenario = () => {
    if (!isToday) setMealForm({ mode: "add", meal: null });
    else if (nextMeal) setTrialType(nextMeal);
    else setSummaryOpen(true);
  };
  const anySheet = Boolean(mealForm || bodyForm || calendarOpen || targetOpen
    || trialType || summaryOpen || copySource);
  const exerciseToday = data?.health?.exerciseMinutes ?? 0;
  const trainingTemplate = data?.templates.find((t) => t.name.includes("力量"))
    ?? data?.templates.find((t) => t.name.includes("有氧"));
  const suggestTraining = isToday && !suggestDismissed && exerciseToday >= 30
    && trainingTemplate && data?.selectedTemplateId !== trainingTemplate.id
    && target?.source !== "manual";

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <main className="mx-auto w-full max-w-3xl px-4 pb-40 lg:max-w-5xl">
        <div className="flex items-center justify-between pt-5 pb-1">
          <button type="button" aria-label="前一天"
            className="h-11 w-11 shrink-0 rounded-full border border-[var(--border)] bg-[var(--surface)] text-lg"
            onClick={() => setDate(shiftDate(date, -1))}>‹</button>
          <button type="button"
            aria-label={`选择日期，当前${isToday ? "今天" : fmtDateLabel(date)}，点开日历查看某一天`}
            aria-haspopup="dialog"
            className="flex min-w-0 items-center gap-2 rounded-full px-3 py-1.5"
            onClick={() => setCalendarOpen(true)}>
            <span className="text-[var(--protein)]"><CalendarIcon /></span>
            <span className="text-center">
              <span className="block text-xl leading-6 font-semibold">
                {isToday ? "今天" : fmtDateLabel(date)}
              </span>
              <span className="block text-xs text-[var(--dim)]">
                {isToday ? fmtDateLabel(date) : date} · 点开日历选日期
              </span>
            </span>
            <span aria-hidden className="text-[var(--dim)]">▾</span>
          </button>
          <button type="button" aria-label="后一天" disabled={date >= today}
            className="h-11 w-11 shrink-0 rounded-full border border-[var(--border)] bg-[var(--surface)] text-lg disabled:opacity-30"
            onClick={() => setDate(shiftDate(date, 1))}>›</button>
        </div>

        <SyncStrip
          syncing={syncing}
          syncStartedAt={syncPending ? data?.syncStartedAt ?? null : null}
          lastSyncAt={data?.lastSyncAt ?? null}
          healthNote={data?.health?.note ?? ""}
          queueCount={queue.length}
          isToday={isToday}
          onRefresh={refresh}
          onBackToday={() => setDate(today)}
          onShowQueue={() => setQueueOpen(!queueOpen)}
          onRetryQueue={() => void flushQueue()}
        />
        {queueOpen && queue.length > 0 && (
          <div className="mb-3 rounded-[18px] border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
            <div className="text-sm font-semibold">未同步项（存在本机，恢复后自动保存，不会重复记）</div>
            <ul className="mt-2 space-y-1 text-sm text-[var(--dim)]">
              {queue.map((q) => (
                <li key={q.clientKey}>
                  {fmtDateLabel(q.date)} {q.mealType} {q.timeLabel} · {Math.round(q.kcal)} kcal
                  {q.items ? ` · ${q.items.split("\n")[0]}` : ""}
                </li>
              ))}
            </ul>
            <button type="button" className="mt-2 text-sm underline" onClick={() => void flushQueue()}>
              立即重试同步
            </button>
          </div>
        )}

        {dash.isPending && <p className="py-16 text-center text-[var(--dim)]">正在翻饮食记录…</p>}
        {dash.error && (
          <div className="py-16 text-center">
            <p className="text-[var(--dim)]">没能读到记录</p>
            <button type="button" className="mt-3 underline" onClick={() => dash.refetch()}>重试</button>
          </div>
        )}

        {data && target && (
          <div className="space-y-3">
            <HeroCard
              totals={totals} target={target} mealCount={data.meals.length}
              isToday={isToday} pendingEstimate={data.pendingEstimate}
              onOpenTarget={() => setTargetOpen(true)}
            />
            {suggestTraining && trainingTemplate && (
              <div className="flex flex-wrap items-center gap-2 rounded-[18px] border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-sm">
                <span>今天已运动 {num(exerciseToday)} 分钟，要切到「{trainingTemplate.name}」目标吗？确认前不改变目标。</span>
                <button type="button" className="ml-auto rounded-full bg-[var(--hero)] px-4 py-2 font-semibold text-[var(--hero-text)]"
                  onClick={() => {
                    void api.selectTemplate({ id: trainingTemplate.id })
                      .then(() => { showToast({ msg: `已切到${trainingTemplate.name}` }); invalidate(); });
                  }}>切换</button>
                <button type="button" className="underline text-[var(--dim)]"
                  onClick={() => setSuggestDismissed(true)}>不用</button>
              </div>
            )}
            <NextMealCard
              isToday={isToday} nextMeal={nextMeal} totals={totals} target={target}
              scenarioLabel={scenarioLabel} onScenario={runScenario}
              onAddMeal={() => setMealForm({ mode: "add", meal: null })}
            />
            <MealsSection key={date}
              meals={data.meals} isToday={isToday} date={date}
              prevDayMeals={data.prevDayMeals}
              onEdit={(m) => setMealForm({ mode: "edit", meal: m })}
              onCorrect={(m) => setMealForm({ mode: "correct", meal: m })}
              onDelete={(m) => void deleteMeal(m)}
              onCopy={(m) => setCopySource(m)}
              onAdd={() => setMealForm({ mode: "add", meal: null })}
            />
            <HealthCard health={data.health} date={date} today={today}
              intakeKcal={totals.kcal} hasMeals={data.meals.length > 0}
              lastSyncAt={data.lastSyncAt} />
            <FavoritesSection
              favorites={data.favorites} date={date} isToday={isToday}
              defaultType={nextMeal ?? defaultMealType(isToday)}
              onToast={showToast} onChanged={invalidate}
            />
            <BodyOverview
              data={data} date={date} today={today} expanded={bodyExpanded}
              onToggle={() => setBodyExpanded(!bodyExpanded)}
              onAddBody={openBodyForm} onEditBody={editBodyRecord}
              onDeleteBody={deleteBodyRecord} onPickDate={setDate}
              intakeKcal={totals.kcal} hasMeals={data.meals.length > 0}
            />
            <ReviewSection
              data={data} date={date} today={today}
              onPickDate={setDate} onToast={showToast} onChanged={invalidate}
              onOpenSummary={() => setSummaryOpen(true)}
            />
            <SleepSection sleepHistory={data.sleepHistory} date={date} today={today} onPickDate={setDate} />
          </div>
        )}
      </main>

      {toast && (
        <div role="status" className="fixed inset-x-0 bottom-28 z-30 flex justify-center px-4">
          <span className="flex items-center gap-3 rounded-full bg-[var(--hero)] px-4 py-2.5 text-sm text-[var(--hero-text)] shadow-md">
            {toast.msg}
            {toast.onUndo && (
              <button type="button" className="font-semibold underline"
                onClick={() => { toast.onUndo?.(); setToast(null); }}>
                {toast.undoLabel ?? "撤销"}
              </button>
            )}
          </span>
        </div>
      )}

      {!anySheet && (
        <div className="fixed inset-x-0 bottom-0 z-10 pb-safe">
          <div className="mx-auto flex max-w-3xl gap-2 px-4 pb-4">
            <button type="button"
              className="min-h-12 flex-[2] rounded-full bg-[var(--hero)] px-3 text-base font-semibold text-[var(--hero-text)] shadow-md"
              onClick={runScenario}>
              {scenarioLabel}
            </button>
            <button type="button"
              className="min-h-12 flex-1 rounded-full border border-[var(--border)] bg-[var(--surface)] px-2 text-base font-semibold shadow-md"
              onClick={() => setMealForm({ mode: "add", meal: null })}>
              ＋记一餐
            </button>
            <button type="button"
              className="min-h-12 flex-1 rounded-full border border-[var(--border)] bg-[var(--surface)] px-2 text-base font-semibold shadow-md"
              onClick={() => setBodyForm("new")}>
              记体重
            </button>
          </div>
        </div>
      )}

      {calendarOpen && (
        <CalendarSheet date={date} today={today} recorded={data?.recorded ?? []}
          onClose={() => setCalendarOpen(false)}
          onPick={(d) => { setDate(d); setCalendarOpen(false); }} />
      )}
      {bodyForm && (
        <BodyForm date={date} today={today}
          record={bodyForm === "new" ? null : bodyForm}
          onClose={() => setBodyForm(null)}
          onSaved={() => {
            showToast({ msg: bodyForm === "new" ? "已记下这次身体记录" : "已更新这条身体记录" });
            setBodyForm(null); invalidate();
          }} />
      )}
      {mealForm && (
        <MealForm date={date} today={today} state={mealForm}
          favorites={data?.favorites ?? []}
          onClose={() => setMealForm(null)}
          onQueue={queueMeal}
          onSaved={(msg, undo) => {
            setMealForm(null); invalidate();
            showToast(undo ? { msg, undoLabel: "撤销修正", onUndo: undo } : { msg });
          }} />
      )}
      {targetOpen && data && (
        <TargetSheet data={data} date={date} isToday={isToday}
          onClose={() => setTargetOpen(false)}
          onChanged={(msg) => { showToast({ msg }); invalidate(); }} />
      )}
      {trialType && data && (
        <TrialSheet mealType={trialType} date={date} totals={totals} target={target!}
          favorites={data.favorites}
          onClose={() => setTrialType(null)}
          onConfirmed={(msg) => { setTrialType(null); showToast({ msg }); invalidate(); }} />
      )}
      {summaryOpen && data && (
        <SummarySheet data={data} date={date} isToday={isToday}
          onClose={() => setSummaryOpen(false)} onToast={showToast} />
      )}
      {copySource && (
        <CopyMealSheet source={copySource} targetDate={date}
          onClose={() => setCopySource(null)}
          onDone={(msg) => { setCopySource(null); showToast({ msg }); invalidate(); }} />
      )}
    </div>
  );
}

function SyncStrip({
  syncing, syncStartedAt, lastSyncAt, healthNote, queueCount, isToday,
  onRefresh, onBackToday, onShowQueue, onRetryQueue,
}: {
  syncing: boolean; syncStartedAt: string | null; lastSyncAt: string | null;
  healthNote: string; queueCount: number; isToday: boolean;
  onRefresh: () => void; onBackToday: () => void;
  onShowQueue: () => void; onRetryQueue: () => void;
}) {
  const [, tick] = useReducer((x: number) => x + 1, 0);
  useEffect(() => {
    if (!syncing) return;
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [syncing]);
  const waited = syncStartedAt
    ? Math.max(0, Math.floor((Date.now() - Date.parse(syncStartedAt)) / 1000)) : 0;
  const background = syncing && waited > 30;
  const fmtTime = (iso: string) => new Date(iso).toLocaleString("zh-CN", {
    timeZone: "Asia/Shanghai", month: "numeric", day: "numeric",
    hour: "2-digit", minute: "2-digit",
  });
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-xs text-[var(--dim)]">
      <span role="status" className="leading-5">
        饮食保存状态：{queueCount > 0 ? `${queueCount} 餐待同步` : "已保存"}
        {" · "}健康数据截至：{healthNote || (lastSyncAt ? fmtTime(lastSyncAt) : "未同步")}
        {" · "}上次检查：{lastSyncAt ? fmtTime(lastSyncAt) : "—"}
        {syncing && (background
          ? ` · 已转后台同步（等待 ${waited} 秒），记录可继续查看和编辑`
          : ` · 同步中，今天的饮食先更新 · 已等待 ${waited} 秒`)}
      </span>
      {queueCount > 0 && (
        <>
          <button type="button" className="underline" onClick={onShowQueue}>查看未同步项</button>
          <button type="button" className="underline" onClick={onRetryQueue}>重试</button>
        </>
      )}
      {background && (
        <button type="button" className="underline" onClick={onRefresh}>重试同步</button>
      )}
      {!isToday && (
        <button type="button" className="underline" onClick={onBackToday}>回到今天</button>
      )}
      <button type="button" aria-label="刷新，同步最新饮食与健康记录"
        className="ml-auto flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-sm font-medium text-[var(--text)]"
        onClick={onRefresh}>
        <RefreshIcon />
        {syncing ? "同步中…" : "刷新"}
      </button>
    </div>
  );
}

function progressRow(
  label: string, value: number, goal: number | null, kind: "budget" | "floor" | "cap",
  unit: string, color: string, onHero: boolean,
) {
  const pct = goal && goal > 0 ? Math.min(100, (value / goal) * 100) : 0;
  const over = goal != null && value > goal;
  let status: string;
  if (goal == null) status = "未设目标";
  else if (kind === "floor") status = value >= goal ? "已达标" : `还差 ${num(round1(goal - value))}${unit}`;
  else if (kind === "budget") status = over ? `超预算 ${num(Math.round(value - goal))}${unit}` : `剩余 ${num(Math.round(goal - value))}${unit}`;
  else status = over ? `超出 ${num(round1(value - goal))}${unit}` : `距上限 ${num(round1(goal - value))}${unit}`;
  return (
    <div key={label}>
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span>
          <i className="mr-1.5 inline-block h-2 w-2 rounded-full" style={{ background: color }} />
          {label}
          <span className={`ml-2 tabular-nums ${onHero ? "text-[var(--hero-dim)]" : "text-[var(--dim)]"}`}>
            {num(round1(value))}{goal != null ? ` / ${num(goal)}` : ""}{unit}
          </span>
        </span>
        <span className="tabular-nums font-medium" style={over && kind !== "floor" ? { color: "var(--fat)" } : undefined}>
          {status}
        </span>
      </div>
      {goal != null && (
        <div className={`mt-1 h-2 overflow-hidden rounded-full ${onHero ? "bg-white/15" : "bg-[var(--border)]"}`}
          role="img" aria-label={`${label} ${num(round1(value))}${unit}，目标 ${num(goal)}${unit}，${status}`}>
          <div className="h-full rounded-full" style={{ width: `${pct}%`, background: color }} />
        </div>
      )}
    </div>
  );
}

function HeroCard({
  totals, target, mealCount, isToday, pendingEstimate, onOpenTarget,
}: {
  totals: Dashboard["totals"]; target: Target; mealCount: number;
  isToday: boolean; pendingEstimate: boolean; onOpenTarget: () => void;
}) {
  const remaining = target.kcal != null ? Math.round(target.kcal - totals.kcal) : null;
  const macroKcal = totals.protein * 4 + totals.fat * 9 + totals.carbs * 4;
  const share = (v: number) => (macroKcal > 0 ? Math.round((v / macroKcal) * 100) : 0);
  const targetLabel = target.source === "manual"
    ? `${isToday ? "今日" : "当日"}手动目标${target.templateName ? `（${target.templateName}）` : ""}`
    : target.source === "template" ? `目标模板：${target.templateName}`
    : "尚未设置热量目标";
  return (
    <section aria-label="目标进度" className="rounded-[18px] bg-[var(--hero)] px-5 py-5 text-[var(--hero-text)]">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="text-sm text-[var(--hero-dim)]">
            {remaining != null
              ? `${isToday ? "今日" : "当日"}剩余预算 · 已记 ${mealCount} 餐`
              : `${isToday ? "今日" : "当日"}已摄入 · 已记 ${mealCount} 餐`}
          </div>
          <div className="font-display mt-1 text-6xl leading-none font-bold tabular-nums">
            {remaining != null ? num(remaining) : num(Math.round(totals.kcal))}
            <span className="ml-2 text-lg font-normal text-[var(--hero-dim)]">kcal</span>
          </div>
          <div className="mt-2 text-sm text-[var(--hero-dim)] tabular-nums">
            {target.kcal != null
              ? `已摄入约 ${num(Math.round(totals.kcal))} / ${num(target.kcal)} kcal`
              : "设置热量目标后，这里显示剩余预算"}
            {pendingEstimate ? " · 有餐次待估，统计不全" : ""}
          </div>
        </div>
        <button type="button" onClick={onOpenTarget}
          className="rounded-full border border-white/30 px-4 py-2 text-sm">
          {target.source === "none" ? "设置目标" : "目标设置"}
        </button>
      </div>
      <div className="mt-4 space-y-3">
        {progressRow("热量", totals.kcal, target.kcal, "budget", " kcal", "var(--carbs)", true)}
        {progressRow("蛋白质", totals.protein, target.proteinMin, "floor", "g", "var(--protein)", true)}
        {progressRow("碳水", totals.carbs, target.carbsMax, "cap", "g", "var(--carbs)", true)}
        {progressRow("脂肪", totals.fat, target.fatMax, "cap", "g", "var(--fat)", true)}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-3 text-xs text-[var(--hero-dim)]">
        <span>{targetLabel} · 预算只按设定目标算，活动消耗不自动叠加</span>
        {macroKcal > 0 && (
          <details className="inline">
            <summary className="cursor-pointer underline">供能占比</summary>
            <span className="ml-2 tabular-nums">
              蛋白质 {share(totals.protein * 4)}% · 脂肪 {share(totals.fat * 9)}% · 碳水 {share(totals.carbs * 4)}%
            </span>
          </details>
        )}
      </div>
    </section>
  );
}

function NextMealCard({
  isToday, nextMeal, totals, target, scenarioLabel, onScenario, onAddMeal,
}: {
  isToday: boolean; nextMeal: MealType | null; totals: Dashboard["totals"];
  target: Target; scenarioLabel: string;
  onScenario: () => void; onAddMeal: () => void;
}) {
  let advice: string;
  if (!isToday) advice = "回看旧日期：补记会记到这一天，不影响今天。";
  else if (!nextMeal) advice = "三餐都记了。看今日总结，或随时加餐。";
  else {
    const parts: string[] = [];
    if (target.proteinMin != null && totals.protein < target.proteinMin) {
      parts.push(`蛋白质还差 ${num(round1(target.proteinMin - totals.protein))}g`);
    } else if (target.proteinMin != null) parts.push("蛋白质已达标");
    if (target.fatMax != null) {
      const left = target.fatMax - totals.fat;
      parts.push(left <= 10 ? "脂肪余量较小，先试算一份少油的" : `脂肪距上限 ${num(round1(left))}g`);
    }
    if (target.kcal != null) parts.push(`剩余预算 ${num(Math.round(target.kcal - totals.kcal))} kcal`);
    advice = parts.length ? `${nextMeal}怎么选：${parts.join("，")}。` : `${nextMeal}怎么选：先试算再决定，确认后才记账。`;
  }
  return (
    <section aria-label="下一餐" className="rounded-[18px] border border-[var(--border)] bg-[var(--surface)] px-5 py-4">
      <p className="text-base leading-6">{advice}</p>
      <div className="mt-3 flex gap-2">
        <button type="button" onClick={onScenario}
          className="min-h-12 flex-[2] rounded-full bg-[var(--hero)] px-4 font-semibold text-[var(--hero-text)]">
          {isToday && nextMeal ? `让 Muse ${scenarioLabel}` : scenarioLabel}
        </button>
        <button type="button" onClick={onAddMeal}
          className="min-h-12 flex-1 rounded-full border border-[var(--border)] px-3 font-semibold">
          ＋记一餐
        </button>
      </div>
      <p className="mt-2 text-xs text-[var(--dim)]">
        也可以直接跟 Muse 说，比如「刚才午饭米饭剩了40g」，或发餐前/餐后照片估算。
      </p>
    </section>
  );
}

function MealRow({
  meal, onEdit, onCorrect, onDelete, onCopy,
}: {
  meal: Meal;
  onEdit: (m: Meal) => void; onCorrect: (m: Meal) => void;
  onDelete: (m: Meal) => void; onCopy: (m: Meal) => void;
}) {
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const summary = meal.items.split("\n").filter(Boolean).join("、") || meal.mealType;
  return (
    <li className="rounded-[18px] border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
      <div className="flex items-center gap-2">
        <button type="button" className="min-w-0 flex-1 text-left"
          aria-expanded={open} aria-label={`${meal.mealType} ${meal.timeLabel} ${summary}，${Math.round(meal.kcal)}千卡，点开看明细`}
          onClick={() => setOpen(!open)}>
          <span className="flex items-baseline gap-2">
            <span className="shrink-0 font-semibold">
              <span aria-hidden className="mr-1 text-[var(--fat)]">{MEAL_ICON[meal.mealType]}</span>
              {meal.mealType}
            </span>
            {meal.timeLabel && <span className="shrink-0 text-xs text-[var(--dim)] tabular-nums">{meal.timeLabel}</span>}
            <span className="min-w-0 flex-1 truncate text-sm text-[var(--dim)]">{summary}</span>
            <span className="shrink-0 tabular-nums">
              <span className="font-display text-xl font-bold">{num(Math.round(meal.kcal))}</span>
              <span className="ml-1 text-xs text-[var(--dim)]">kcal{meal.pendingEstimate ? " · 待估" : ""}</span>
            </span>
          </span>
        </button>
        <button type="button" aria-label={`${meal.mealType}更多操作`} aria-expanded={menu}
          className="h-11 w-11 shrink-0 rounded-full border border-[var(--border)]"
          onClick={() => setMenu(!menu)}>···</button>
      </div>
      {menu && (
        <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label={`${meal.mealType}操作`}>
          <button type="button" className="rounded-full border border-[var(--border)] px-4 py-2 text-sm"
            onClick={() => { setMenu(false); onEdit(meal); }}>编辑</button>
          <button type="button" className="rounded-full border border-[var(--border)] px-4 py-2 text-sm"
            onClick={() => { setMenu(false); onCorrect(meal); }}>餐后修正（剩量）</button>
          <button type="button" className="rounded-full border border-[var(--border)] px-4 py-2 text-sm"
            onClick={() => { setMenu(false); onCopy(meal); }}>复制到这一天</button>
          <button type="button" className="rounded-full border border-[var(--border)] px-4 py-2 text-sm"
            style={{ color: "var(--fat)" }}
            onClick={() => { setMenu(false); onDelete(meal); }}>删除（可撤销）</button>
        </div>
      )}
      {open && (
        <div className="mt-2 border-t border-[var(--border)] pt-3">
          {meal.items && (
            <ul className="space-y-0.5 text-sm leading-6">
              {meal.items.split("\n").filter(Boolean).map((line, i) => (
                <li key={i} className="flex gap-2">
                  <span aria-hidden className="text-[var(--dim)]">·</span>{line}
                </li>
              ))}
            </ul>
          )}
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm tabular-nums">
            <span style={{ color: "var(--protein)" }}>蛋白质 {num(meal.protein)}g</span>
            <span style={{ color: "var(--fat)" }}>脂肪 {num(meal.fat)}g</span>
            <span style={{ color: "var(--carbs)" }}>碳水 {num(meal.carbs)}g</span>
          </div>
          {(meal.estimateLow != null || meal.estimateHigh != null) && (
            <p className="mt-1 text-xs text-[var(--dim)] tabular-nums">
              估算区间 {meal.estimateLow != null ? Math.round(meal.estimateLow) : "—"}
              –{meal.estimateHigh != null ? Math.round(meal.estimateHigh) : "—"} kcal
            </p>
          )}
          {meal.uncertainty && <p className="mt-1 text-xs text-[var(--dim)]">误差来源：{meal.uncertainty}</p>}
          {meal.correctionNote && <p className="mt-1 text-xs text-[var(--dim)]">已修正：{meal.correctionNote}</p>}
          {meal.note && <p className="mt-1 text-xs leading-5 text-[var(--dim)]">{meal.note}</p>}
          {meal.photos.length > 0 && (
            <div className="mt-2 flex gap-2">
              {meal.photos.map((ph) => (
                <figure key={ph.id} className="w-24">
                  <img src={ph.url} alt={`${meal.mealType}${ph.kind}照片`}
                    className="h-24 w-24 rounded-[12px] object-cover" />
                  <figcaption className="mt-1 text-center text-xs text-[var(--dim)]">{ph.kind}</figcaption>
                </figure>
              ))}
            </div>
          )}
        </div>
      )}
    </li>
  );
}

function MealsSection({
  meals, isToday, date, prevDayMeals, onEdit, onCorrect, onDelete, onCopy, onAdd,
}: {
  meals: Meal[]; isToday: boolean; date: string; prevDayMeals: Meal[];
  onEdit: (m: Meal) => void; onCorrect: (m: Meal) => void;
  onDelete: (m: Meal) => void; onCopy: (m: Meal) => void; onAdd: () => void;
}) {
  // Today leads with the latest two meals; a historical day is opened to
  // review it, so show every meal at once instead of looking incomplete.
  const [showAll, setShowAll] = useState(!isToday);
  const recent = [...meals].reverse().slice(0, 2);
  const prevBreakfast = prevDayMeals.find((m) => m.mealType === "早餐");
  const hasBreakfast = meals.some((m) => m.mealType === "早餐");
  return (
    <section aria-label="餐次" className="rounded-[18px] border border-[var(--border)] bg-[var(--surface)] px-4 py-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{isToday ? "今天吃了什么" : `${fmtDateLabel(date)}吃了什么`}</h2>
        <span className="text-xs text-[var(--dim)]">
          {isToday && !showAll ? "最近一餐在前" : `按时间正序 · 共 ${meals.length} 餐`}
        </span>
      </div>
      {meals.length === 0 ? (
        <p className="mt-3 text-sm leading-6 text-[var(--dim)]">
          还没有餐次记录。{isToday ? "吃了什么发给我，或点下面记一餐。" : "可以补记这一天。"}
        </p>
      ) : (
        <ul className="mt-3 space-y-2">
          {(showAll ? meals : recent).map((meal) => (
            <MealRow key={meal.id} meal={meal} onEdit={onEdit} onCorrect={onCorrect}
              onDelete={onDelete} onCopy={onCopy} />
          ))}
        </ul>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {meals.length > 2 && (
          <button type="button" className="rounded-full border border-[var(--border)] px-4 py-2 text-sm"
            aria-expanded={showAll} onClick={() => setShowAll(!showAll)}>
            {showAll ? "只看最近两餐" : `全天回看（按时间正序，共 ${meals.length} 餐）`}
          </button>
        )}
        {prevBreakfast && !hasBreakfast && (
          <button type="button" className="rounded-full border border-[var(--border)] px-4 py-2 text-sm"
            onClick={() => onCopy(prevBreakfast)}>
            复制{isToday ? "昨天" : "前一天"}早餐（{Math.round(prevBreakfast.kcal)} kcal）
          </button>
        )}
        <button type="button" className="rounded-full border border-[var(--border)] px-4 py-2 text-sm"
          onClick={onAdd}>＋记一餐</button>
      </div>
    </section>
  );
}

function FavoritesSection({
  favorites, date, isToday, defaultType, onToast, onChanged,
}: {
  favorites: Favorite[]; date: string; isToday: boolean; defaultType: MealType;
  onToast: (t: Toast) => void; onChanged: () => void;
}) {
  const [applying, setApplying] = useState<Favorite | null>(null);
  const [mealType, setMealType] = useState<MealType>(defaultType);
  const [quantity, setQuantity] = useState(1);
  const [editing, setEditing] = useState<Favorite | "new" | null>(null);
  const applyKey = useRef(newKey());
  const apply = useMutation({
    mutationFn: (fav: Favorite) => api.applyFavorite({
      favoriteId: fav.id, date, mealType, quantity,
      timeLabel: isToday ? nowTime() : "", clientKey: applyKey.current,
    }),
    onSuccess: (r) => {
      onToast({ msg: r.duplicated ? "这一餐已经记过了，没有重复记" : "已记下这一餐" });
      setApplying(null); applyKey.current = newKey(); onChanged();
    },
    onError: () => onToast({ msg: "保存失败，稍后再试（重试不会重复记）" }),
  });
  const del = useMutation({
    mutationFn: (id: number) => api.deleteFavorite({ id }),
    onSuccess: () => { onToast({ msg: "已删除这个常吃组合" }); onChanged(); },
    onError: () => onToast({ msg: "删除失败，稍后再试" }),
  });
  const nutrition = (f: Favorite) => [
    f.kcal != null ? `${Math.round(f.kcal)} kcal` : "热量待估",
    f.protein != null ? `蛋白 ${num(f.protein)}g` : null,
    f.fat != null ? `脂肪 ${num(f.fat)}g` : null,
    f.carbs != null ? `碳水 ${num(f.carbs)}g` : null,
  ].filter(Boolean).join(" · ");
  return (
    <section aria-label="常吃组合" className="rounded-[18px] border border-[var(--border)] bg-[var(--surface)] px-4 py-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">常吃组合</h2>
        <button type="button" className="rounded-full border border-[var(--border)] px-4 py-2 text-sm"
          onClick={() => setEditing("new")}>＋新增</button>
      </div>
      {favorites.length === 0 ? (
        <p className="mt-2 text-sm text-[var(--dim)]">还没有常吃组合，新增后一键记餐。</p>
      ) : (
        <ul className="mt-3 space-y-2">
          {favorites.map((f) => (
            <li key={f.id} className="rounded-[14px] border border-[var(--border)] px-3 py-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <div className="min-w-0 flex-1">
                  <div className="font-medium">{f.name}</div>
                  <div className="text-xs text-[var(--dim)] tabular-nums">{nutrition(f)}</div>
                </div>
                <button type="button" className="rounded-full bg-[var(--hero)] px-4 py-2 text-sm font-semibold text-[var(--hero-text)]"
                  aria-expanded={applying?.id === f.id}
                  onClick={() => {
                    setApplying(applying?.id === f.id ? null : f);
                    setMealType(defaultType); setQuantity(1); applyKey.current = newKey();
                  }}>记一餐</button>
                <button type="button" className="px-2 text-sm text-[var(--dim)] underline"
                  aria-label={`编辑常吃组合${f.name}`} onClick={() => setEditing(f)}>编辑</button>
                <button type="button" className="px-2 text-sm text-[var(--dim)] underline"
                  aria-label={`删除常吃组合${f.name}`} onClick={() => del.mutate(f.id)}>删除</button>
              </div>
              {applying?.id === f.id && (
                <div className="mt-3 border-t border-[var(--border)] pt-3">
                  <div className="flex flex-wrap items-center gap-2" role="group" aria-label="记为哪一餐">
                    {MEAL_TYPES.map((t) => (
                      <button key={t} type="button" aria-pressed={mealType === t}
                        className={`rounded-full px-3.5 py-2 text-sm ${mealType === t
                          ? "bg-[var(--hero)] font-semibold text-[var(--hero-text)]"
                          : "border border-[var(--border)]"}`}
                        onClick={() => setMealType(t)}>{t}</button>
                    ))}
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-3">
                    <span className="text-sm">份量</span>
                    <button type="button" aria-label="减少份量"
                      className="h-11 w-11 rounded-full border border-[var(--border)]"
                      onClick={() => setQuantity(Math.max(0.5, round1(quantity - 0.5)))}>−</button>
                    <span className="min-w-10 text-center tabular-nums">×{num(quantity)}</span>
                    <button type="button" aria-label="增加份量"
                      className="h-11 w-11 rounded-full border border-[var(--border)]"
                      onClick={() => setQuantity(Math.min(5, round1(quantity + 0.5)))}>＋</button>
                    <button type="button" disabled={apply.isPending}
                      className="ml-auto min-h-11 rounded-full bg-[var(--hero)] px-5 font-semibold text-[var(--hero-text)] disabled:opacity-50"
                      onClick={() => apply.mutate(f)}>
                      {apply.isPending ? "保存中…" : "确认记录"}
                    </button>
                  </div>
                  {(f.kcal == null || f.protein == null || f.fat == null || f.carbs == null) && (
                    <p className="mt-2 text-xs text-[var(--dim)]">有营养项未提供，这餐会标「待估」，已知部分照常计入。</p>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <FavoriteForm favorite={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); onToast({ msg: "已保存常吃组合" }); onChanged(); }} />
      )}
    </section>
  );
}

function FavoriteForm({
  favorite, onClose, onSaved,
}: {
  favorite: Favorite | null; onClose: () => void; onSaved: () => void;
}) {
  const [name, setName] = useState(favorite?.name ?? "");
  const [items, setItems] = useState(favorite?.items ?? "");
  const [kcal, setKcal] = useState(favorite?.kcal != null ? String(favorite.kcal) : "");
  const [protein, setProtein] = useState(favorite?.protein != null ? String(favorite.protein) : "");
  const [fat, setFat] = useState(favorite?.fat != null ? String(favorite.fat) : "");
  const [carbs, setCarbs] = useState(favorite?.carbs != null ? String(favorite.carbs) : "");
  const [note, setNote] = useState(favorite?.note ?? "");
  const [error, setError] = useState("");
  const parse = (v: string) => (v.trim() === "" ? null : Number(v));
  const save = useMutation({
    mutationFn: () => api.saveFavorite({
      ...(favorite ? { id: favorite.id } : {}),
      name: name.trim(), items: items.trim(),
      kcal: parse(kcal), protein: parse(protein), fat: parse(fat), carbs: parse(carbs),
      note: note.trim(),
    }),
    onSuccess: onSaved,
    onError: () => setError("保存失败，检查一下数字再试"),
  });
  const inputCls = "w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 text-base tabular-nums";
  const fields: Array<[string, string, (v: string) => void, string]> = [
    ["热量 kcal", kcal, setKcal, "fav-kcal"],
    ["蛋白质 g", protein, setProtein, "fav-protein"],
    ["脂肪 g", fat, setFat, "fav-fat"],
    ["碳水 g", carbs, setCarbs, "fav-carbs"],
  ];
  return (
    <Sheet label={favorite ? "编辑常吃组合" : "新增常吃组合"} onClose={onClose}>
      <form onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim()) { setError("给这个组合起个名字"); return; }
        setError(""); save.mutate();
      }}>
        <label className="block text-sm text-[var(--dim)]" htmlFor="fav-name">名称</label>
        <input {...FIELDS.saveFavorite.name} id="fav-name" value={name} className={`${inputCls} mt-1`}
          placeholder="如 鸡蛋燕麦早餐" onChange={(e) => setName(e.target.value)} />
        <label className="mt-4 block text-sm text-[var(--dim)]" htmlFor="fav-items">
          明细（每行一种；全蛋、蛋白、蛋黄分行写，方便单独改份量）
        </label>
        <textarea {...FIELDS.saveFavorite.items} id="fav-items" rows={3} value={items} className={`${inputCls} mt-1`}
          placeholder={"全蛋 2 个\n蛋白 1 个\n燕麦 40g"} onChange={(e) => setItems(e.target.value)} />
        <div className="mt-4 grid grid-cols-2 gap-3">
          {fields.map(([label, value, set, id]) => (
            <div key={id}>
              <label className="text-sm text-[var(--dim)]" htmlFor={id}>{label}</label>
              <input id={id} type="number" inputMode="decimal" value={value} placeholder="未知留空"
                className={`${inputCls} mt-1`} onChange={(e) => set(e.target.value)} />
            </div>
          ))}
        </div>
        <p className="mt-2 text-xs text-[var(--dim)]">没提供的营养项留空，不要填 0——会按「待估」处理。</p>
        <label className="mt-4 block text-sm text-[var(--dim)]" htmlFor="fav-note">备注（标签来源等）</label>
        <input {...FIELDS.saveFavorite.note} id="fav-note" value={note} className={`${inputCls} mt-1`}
          onChange={(e) => setNote(e.target.value)} />
        {error && <p role="alert" className="mt-2 text-sm" style={{ color: "var(--fat)" }}>{error}</p>}
        <button type="submit" disabled={save.isPending}
          className="mt-5 min-h-12 w-full rounded-full bg-[var(--hero)] font-semibold text-[var(--hero-text)] disabled:opacity-50">
          {save.isPending ? "保存中…" : "保存"}
        </button>
      </form>
    </Sheet>
  );
}

function Sheet({
  label, onClose, children,
}: {
  label: string; onClose: () => void; children: React.ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-20 flex items-end bg-black/45" role="dialog" aria-modal="true" aria-label={label}>
      <div className="max-h-[92dvh] w-full overflow-y-auto rounded-t-[24px] bg-[var(--surface)] px-5 pt-5 pb-safe">
        <div className="mx-auto max-w-3xl pb-6">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 className="text-xl font-semibold">{label}</h2>
            <button type="button" aria-label="关闭"
              className="h-11 w-11 shrink-0 rounded-full border border-[var(--border)] text-lg"
              onClick={onClose}>×</button>
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}

function latestWeight(data: Dashboard): { weight: number; date: string; source: string } | null {
  const byDate = new Map<string, { weight: number; date: string; source: string }>();
  for (const h of data.weightHistory) {
    if (h.weightKg != null) byDate.set(h.date, { weight: h.weightKg, date: h.date, source: "Apple Health" });
  }
  for (const r of data.bodyRecords) {
    if (r.weightKg != null) byDate.set(r.date, { weight: r.weightKg, date: r.date, source: "手动记录" });
  }
  const all = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  return all[all.length - 1] ?? null;
}

function BodyOverview({
  data, date, today, expanded, onToggle, onAddBody, onEditBody, onDeleteBody,
  onPickDate, intakeKcal, hasMeals,
}: {
  data: Dashboard; date: string; today: string; expanded: boolean;
  onToggle: () => void; onAddBody: () => void;
  onEditBody: (r: BodyRecord) => void; onDeleteBody: (id: number) => void;
  onPickDate: (d: string) => void; intakeKcal: number; hasMeals: boolean;
}) {
  const w = latestWeight(data);
  const health = data.health;
  const sleep = [...data.sleepHistory].reverse().find((n) => n.date <= date)
    ?? data.sleepHistory[data.sleepHistory.length - 1];
  // Expanding/collapsing the trend area changes the page height below this
  // section; on iPhone the webview then flashed and dropped the scroll
  // position back to the top (the user ). Anchor the toggle button
  // to its pre-tap viewport spot: capture before toggling, restore in a
  // layout effect (before paint, so no flash is seen), and once more after
  // paint in case the browser adjusts scroll anchoring late. The expanded
  // subtree also stays mounted once opened, so re-expanding never remounts
  // the charts.
  const toggleRef = useRef<HTMLButtonElement | null>(null);
  const anchorRef = useRef<{ scroller: HTMLElement; buttonTop: number } | null>(null);
  const [everExpanded, setEverExpanded] = useState(expanded);
  const handleToggle = () => {
    const btn = toggleRef.current;
    if (btn) {
      let scroller: HTMLElement | null = btn.parentElement;
      while (scroller) {
        const overflowY = getComputedStyle(scroller).overflowY;
        if ((overflowY === "auto" || overflowY === "scroll")
          && scroller.scrollHeight > scroller.clientHeight) break;
        scroller = scroller.parentElement;
      }
      anchorRef.current = {
        scroller: scroller ?? document.documentElement,
        buttonTop: btn.getBoundingClientRect().top,
      };
    }
    if (!expanded) setEverExpanded(true);
    onToggle();
  };
  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    const btn = toggleRef.current;
    if (!anchor || !btn) return;
    anchorRef.current = null;
    const restore = () => {
      if (!btn.isConnected) return;
      const delta = btn.getBoundingClientRect().top - anchor.buttonTop;
      if (Math.abs(delta) > 1) anchor.scroller.scrollTop += delta;
    };
    restore();
    const raf = requestAnimationFrame(() => requestAnimationFrame(restore));
    return () => cancelAnimationFrame(raf);
  }, [expanded]);
  return (
    <section aria-label="身体概览" className="rounded-[18px] border border-[var(--border)] bg-[var(--surface)] px-4 py-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">身体概览</h2>
        <button type="button" ref={toggleRef} aria-expanded={expanded}
          aria-controls="body-trends"
          className="rounded-full border border-[var(--border)] px-4 py-2 text-sm" onClick={handleToggle}>
          {expanded ? "收起趋势" : "查看体重、活动与睡眠趋势"}
        </button>
      </div>
      <dl className="mt-3 grid grid-cols-3 gap-3">
        <div>
          <dt className="text-xs text-[var(--dim)]">最新体重</dt>
          <dd className="font-display mt-0.5 text-2xl font-bold tabular-nums">
            {w ? num(w.weight) : "—"}<span className="ml-1 text-xs font-normal text-[var(--dim)]">kg</span>
          </dd>
          <dd className="text-xs text-[var(--dim)]">{w ? `${fmtDateLabel(w.date)} · ${w.source}` : "未记录"}</dd>
        </div>
        <div>
          <dt className="text-xs text-[var(--dim)]">活动（{date === today ? "今天" : fmtDateLabel(date)}）</dt>
          <dd className="font-display mt-0.5 text-2xl font-bold tabular-nums">
            {health ? health.steps.toLocaleString("zh-CN") : "—"}
            <span className="ml-1 text-xs font-normal text-[var(--dim)]">步</span>
          </dd>
          <dd className="text-xs text-[var(--dim)] tabular-nums">
            {health ? `运动 ${num(health.exerciseMinutes)} 分钟` : "无 Apple Health 数据"}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-[var(--dim)]">昨夜睡眠</dt>
          <dd className="font-display mt-0.5 text-2xl font-bold tabular-nums">
            {sleep ? fmtDuration(sleep.sleepMinutes) : "—"}
          </dd>
          <dd className="text-xs text-[var(--dim)] tabular-nums">
            {sleep ? `${sleep.bedtime || "—"} 入睡 · ${sleep.wakeTime || "—"} 醒` : "无睡眠数据"}
          </dd>
        </div>
      </dl>
      {everExpanded && (
        <div id="body-trends" className={`mt-4 space-y-3 ${expanded ? "" : "hidden"}`}>
          <BodySection records={data.bodyRecords} weightHistory={data.weightHistory}
            date={date} today={today} onAdd={onAddBody} onEdit={onEditBody} onDelete={onDeleteBody} />
          {data.days.length > 1 && (
            <EnergyTrend days={data.days} healthDays={data.healthDays}
              date={date} today={today} onPickDate={onPickDate} />
          )}
        </div>
      )}
    </section>
  );
}

const HealthCard = memo(function HealthCard({
  health, date, today, intakeKcal, hasMeals, lastSyncAt,
}: {
  health: HealthDay | null; date: string; today: string;
  intakeKcal: number; hasMeals: boolean; lastSyncAt: string | null;
}) {
  const tiles: Array<{ label: string; value: string; unit: string }> = health
    ? [
        { label: "步数", value: health.steps.toLocaleString("zh-CN"), unit: "步" },
        { label: "运动", value: num(health.exerciseMinutes), unit: "分钟" },
        { label: "活动能量", value: num(Math.round(health.activeKcal)), unit: "kcal" },
        { label: "静息能量", value: num(Math.round(health.basalKcal)), unit: "kcal" },
        ...(health.restingHr != null ? [{ label: "静息心率", value: num(health.restingHr), unit: "bpm" }] : []),
        ...(health.hrvMs != null ? [{ label: "HRV", value: `约 ${num(Math.round(health.hrvMs))}`, unit: "ms" }] : []),
        ...(health.spo2Pct != null ? [{ label: "血氧", value: num(health.spo2Pct), unit: "%" }] : []),
        ...(health.weightKg != null ? [{ label: "体重", value: num(health.weightKg), unit: "kg" }] : []),
        ...(health.bodyFatPct != null ? [{ label: "体脂率", value: num(health.bodyFatPct), unit: "%" }] : []),
      ]
    : [];
  const diff = health ? Math.round(intakeKcal - health.totalKcal) : 0;
  return (
    <section aria-label="活动与消耗" className="rounded-[18px] border border-[var(--border)] bg-[var(--surface)] px-5 py-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-lg font-semibold">活动与消耗</h3>
        <span className="text-xs text-[var(--dim)]">
          Apple Health · {date === today ? "今天" : fmtDateLabel(date)}
          {health?.note ? ` · ${health.note}` : ""}
        </span>
      </div>
      {health ? (
        <>
          <div className="mt-3 flex flex-wrap items-end gap-x-6 gap-y-2">
            <div>
              <div className="text-xs text-[var(--dim)]">
                {date === today ? "截至当前的累计消耗" : "当日总消耗"}（活动 + 静息，同一时段相加）
              </div>
              <div className="font-display mt-1 text-4xl leading-none font-bold tabular-nums">
                {Math.round(health.totalKcal).toLocaleString("zh-CN")}
                <span className="ml-1 text-sm font-normal text-[var(--dim)]">kcal</span>
              </div>
            </div>
            <p className="max-w-xs text-xs leading-5 text-[var(--dim)]">
              消耗不自动叠加到摄入预算；训练消耗已含在活动能量里，不重复计。
            </p>
          </div>
          <dl className="mt-5 grid grid-cols-3 gap-x-3 gap-y-4 sm:grid-cols-4">
            {tiles.map((t) => (
              <div key={t.label} className="min-w-0">
                <dt className="text-xs text-[var(--dim)]">{t.label}</dt>
                <dd className="mt-1 whitespace-nowrap tabular-nums">
                  <span className={`font-display font-semibold ${t.value.length > 6 ? "text-base" : "text-lg"}`}>{t.value}</span>
                  {t.unit && <span className="ml-0.5 text-xs text-[var(--dim)]">{t.unit}</span>}
                </dd>
              </div>
            ))}
          </dl>
          <div className="mt-5 rounded-[14px] bg-[var(--bg)] px-4 py-3">
            {hasMeals ? (
              <>
                <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1 tabular-nums">
                  <span className="text-sm text-[var(--dim)]">
                    摄入 {Math.round(intakeKcal).toLocaleString("zh-CN")} kcal − 消耗{" "}
                    {Math.round(health.totalKcal).toLocaleString("zh-CN")} kcal =
                  </span>
                  <strong className="text-lg" style={{ color: energyBalance(diff).color }}>
                    {energyBalance(diff).label} {energyBalance(diff).value}
                  </strong>
                </p>
                <p className="mt-1 text-xs leading-5 text-[var(--dim)]">
                  {date === today
                    ? "截至当前的结果；当天未结束，摄入和消耗还会继续变化。"
                    : "当日摄入减去当日总消耗的结果。"}
                </p>
              </>
            ) : (
              <p className="text-sm text-[var(--dim)]">这一天无饮食记录，不计算热量盈余或缺口。</p>
            )}
          </div>
          {date === today && (
            <p className="mt-3 text-xs leading-5 text-[var(--dim)]">
              今天的数字随手机、手表上传陆续补齐
              {lastSyncAt
                ? `，上次检查 ${new Date(lastSyncAt).toLocaleTimeString("zh-CN", { timeZone: "Asia/Shanghai", hour: "2-digit", minute: "2-digit" })}`
                : ""}
              ；和手机差一截时点上面「刷新」。
            </p>
          )}
        </>
      ) : (
        <p className="mt-3 text-sm leading-6 text-[var(--dim)]">
          这一天还没有 Apple Health 数据。点上面「刷新」同步，饮食记录不受影响。
        </p>
      )}
    </section>
  );
});

function bodySummary(r: BodyRecord): string {
  const parts: string[] = [];
  if (r.weightKg != null) parts.push(`${num(r.weightKg)} kg`);
  if (r.bodyFatPct != null) parts.push(`体脂 ${num(r.bodyFatPct)}%`);
  if (r.waistCm != null) parts.push(`腰围 ${num(r.waistCm)} cm`);
  if (r.chestCm != null) parts.push(`胸围 ${num(r.chestCm)} cm`);
  if (r.hipCm != null) parts.push(`臀围 ${num(r.hipCm)} cm`);
  return parts.join(" · ");
}

const BodySection = memo(function BodySection({
  records, weightHistory, date, today, onAdd, onEdit, onDelete,
}: {
  records: BodyRecord[]; weightHistory: WeightPoint[];
  date: string; today: string;
  onAdd: () => void; onEdit: (r: BodyRecord) => void; onDelete: (id: number) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const points = useMemo(() => {
    const byDate = new Map<string, { date: string; weight: number; source: "apple" | "manual" }>();
    for (const h of weightHistory) {
      if (h.weightKg != null) byDate.set(h.date, { date: h.date, weight: h.weightKg, source: "apple" });
    }
    for (const r of records) {
      if (r.weightKg != null) byDate.set(r.date, { date: r.date, weight: r.weightKg, source: "manual" });
    }
    return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  }, [records, weightHistory]);
  const latest = points[points.length - 1];
  const prev = points[points.length - 2];
  const delta = latest && prev ? latest.weight - prev.weight : null;
  const last7 = latest ? points.filter((p) => p.date > shiftDate(latest.date, -7) && p.date <= latest.date) : [];
  const mean7 = last7.length ? last7.reduce((a, p) => a + p.weight, 0) / last7.length : null;
  const manualFat = [...records].reverse().find((r) => r.bodyFatPct != null);
  const appleFat = [...weightHistory].reverse().find((h) => h.bodyFatPct != null);
  const latestFat = manualFat && (!appleFat || manualFat.date >= appleFat.date)
    ? { value: manualFat.bodyFatPct ?? 0, date: manualFat.date, source: "手动记录" }
    : appleFat ? { value: appleFat.bodyFatPct ?? 0, date: appleFat.date, source: "Apple Health" } : null;
  const latestWaist = [...records].reverse().find((r) => r.waistCm != null);
  const history = [...records].reverse();
  const visible = showAll ? history : history.slice(0, 6);
  const signed = (v: number) => `${v > 0 ? "+" : ""}${v.toFixed(1)}`;
  return (
    <section aria-label="体重与围度" className="rounded-[18px] border border-[var(--border)] bg-[var(--surface)] px-5 py-5">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-lg font-semibold">体重与围度</h3>
        <button type="button" className="rounded-full bg-[var(--hero)] px-4 py-2 text-sm font-semibold text-[var(--hero-text)]"
          onClick={onAdd}>＋ 记体重</button>
      </div>
      {points.length === 0 && records.length === 0 ? (
        <p className="mt-3 text-sm leading-6 text-[var(--dim)]">
          还没有体重数据。Apple Health 里有的话点「刷新」同步；也可以手动记，体脂率、腰围顺手一起记。
        </p>
      ) : (
        <>
          <div className="mt-4 grid grid-cols-3 gap-3">
            <div>
              <div className="text-xs text-[var(--dim)]">最新体重</div>
              <div className="font-display mt-0.5 text-2xl font-bold tabular-nums">
                {latest ? num(latest.weight) : "—"}
                <span className="ml-1 text-xs font-normal text-[var(--dim)]">kg</span>
              </div>
              <div className="text-xs leading-5 text-[var(--dim)]">
                {latest ? `${fmtDateLabel(latest.date)} · ${latest.source === "apple" ? "Apple Health" : "手动记录"}` : ""}
                {delta != null && prev
                  ? <><br />较上次（{fmtDateLabel(prev.date)}）{delta === 0 ? "持平" : `${signed(delta)} kg`}</>
                  : null}
                {mean7 != null && <><br />近7天均值 {mean7.toFixed(1)} kg（有效 {last7.length} 天）</>}
              </div>
            </div>
            <div>
              <div className="text-xs text-[var(--dim)]">体脂率</div>
              <div className="font-display mt-0.5 text-2xl font-bold tabular-nums">
                {latestFat ? num(latestFat.value) : "—"}
                <span className="ml-1 text-xs font-normal text-[var(--dim)]">%</span>
              </div>
              <div className="text-xs leading-5 text-[var(--dim)]">
                {latestFat ? `${fmtDateLabel(latestFat.date)} · ${latestFat.source}` : "未记录"}
              </div>
            </div>
            <div>
              <div className="text-xs text-[var(--dim)]">腰围</div>
              <div className="font-display mt-0.5 text-2xl font-bold tabular-nums">
                {latestWaist?.waistCm != null ? num(latestWaist.waistCm) : "—"}
                <span className="ml-1 text-xs font-normal text-[var(--dim)]">cm</span>
              </div>
              <div className="text-xs leading-5 text-[var(--dim)]">
                {latestWaist ? fmtDateLabel(latestWaist.date) : "未记录"}
              </div>
            </div>
          </div>
          {points.length >= 2 && <WeightChart points={points} />}
          {points.length === 1 && latest && (
            <p className="mt-3 text-sm text-[var(--dim)]">
              目前只有一次体重记录（{fmtDateLabel(latest.date)} {num(latest.weight)} kg），多记几次会出现趋势图。
            </p>
          )}
          {history.length > 0 && (
            <>
              <ul className="mt-3 divide-y divide-[var(--border)]">
                {visible.map((r) => (
                  <li key={r.id} className="flex items-center gap-2 py-2">
                    <div className="min-w-0 flex-1">
                      <div className="text-sm tabular-nums">
                        <span className={r.date === date ? "font-bold" : ""}>
                          {r.date === today ? "今天" : fmtDateLabel(r.date)}
                        </span>
                        <span className="ml-2">{bodySummary(r)}</span>
                      </div>
                      {r.note && <div className="text-xs text-[var(--dim)]">{r.note}</div>}
                    </div>
                    <button type="button" className="shrink-0 px-2 text-sm text-[var(--dim)] underline"
                      aria-label={`编辑${fmtDateLabel(r.date)}的身体记录`} onClick={() => onEdit(r)}>编辑</button>
                    <button type="button" className="shrink-0 px-2 text-sm text-[var(--dim)] underline"
                      aria-label={`删除${fmtDateLabel(r.date)}的身体记录`} onClick={() => onDelete(r.id)}>删除</button>
                  </li>
                ))}
              </ul>
              {history.length > 6 && (
                <button type="button" className="mt-2 text-sm text-[var(--dim)] underline"
                  onClick={() => setShowAll(!showAll)}>
                  {showAll ? "收起" : `查看全部 ${history.length} 条`}
                </button>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
});

function WeightChart({
  points,
}: {
  points: Array<{ date: string; weight: number; source: "apple" | "manual" }>;
}) {
  const RANGES = [
    { label: "7天", days: 7 }, { label: "30天", days: 30 },
    { label: "3月", days: 90 }, { label: "全部", days: 0 },
  ] as const;
  const [rangeDays, setRangeDays] = useState<number>(30);
  const [scrub, setScrub] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const latestDate = points[points.length - 1]?.date ?? "";
  const visible = rangeDays === 0 ? points
    : points.filter((p) => p.date > shiftDate(latestDate, -rangeDays));
  const shown = visible.length >= 2 ? visible : points.slice(-2);
  const active = shown[Math.min(scrub ?? shown.length - 1, shown.length - 1)] ?? shown[shown.length - 1];
  const first = shown[0];
  const rangeChange = active && first ? active.weight - first.weight : 0;
  const values = shown.map((p) => p.weight);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const avg = values.reduce((a, b) => a + b, 0) / values.length;
  const W = 640; const H = 260; const padL = 46; const padR = 18; const padT = 24; const padB = 34;
  const span = Math.max(0.8, max - min);
  const lo = min - span * 0.25;
  const hi = max + span * 0.25;
  const t0 = new Date(`${shown[0]?.date}T00:00:00`).getTime();
  const t1 = new Date(`${shown[shown.length - 1]?.date}T00:00:00`).getTime();
  const x = (d: string) => {
    const t = new Date(`${d}T00:00:00`).getTime();
    const f = t1 > t0 ? (t - t0) / (t1 - t0) : 0.5;
    return padL + f * (W - padL - padR);
  };
  const y = (v: number) => padT + (1 - (v - lo) / (hi - lo)) * (H - padT - padB);
  const line = shown.map((p) => `${x(p.date).toFixed(1)},${y(p.weight).toFixed(1)}`).join(" ");
  const area = `${padL},${H - padB} ${line} ${(W - padR).toFixed(1)},${H - padB}`;
  const maLine = shown.length >= 7
    ? shown.map((p, i) => {
        const window = shown.slice(Math.max(0, i - 6), i + 1);
        const m = window.reduce((a, q) => a + q.weight, 0) / window.length;
        return `${x(p.date).toFixed(1)},${y(m).toFixed(1)}`;
      }).join(" ")
    : "";
  const gridValues = [lo + (hi - lo) * 0.15, (lo + hi) / 2, hi - (hi - lo) * 0.15];
  const tickIdx = [0, Math.floor((shown.length - 1) / 2), shown.length - 1]
    .filter((v, i, a) => a.indexOf(v) === i);
  const dateTick = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
  const scrubTo = (clientX: number) => {
    const svg = svgRef.current;
    if (!svg || shown.length === 0) return;
    const rect = svg.getBoundingClientRect();
    const vx = ((clientX - rect.left) / rect.width) * W;
    let best = 0; let bestDist = Infinity;
    shown.forEach((p, i) => {
      const dist = Math.abs(x(p.date) - vx);
      if (dist < bestDist) { bestDist = dist; best = i; }
    });
    setScrub(best);
  };
  return (
    <div className="mt-3">
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="体重图表时间范围">
        {RANGES.map((r) => (
          <button key={r.label} type="button" aria-pressed={rangeDays === r.days}
            className={`rounded-full px-3.5 py-1.5 text-sm ${rangeDays === r.days
              ? "bg-[var(--hero)] font-semibold text-[var(--hero-text)]"
              : "border border-[var(--border)] text-[var(--dim)]"}`}
            onClick={() => { setRangeDays(r.days); setScrub(null); }}>
            {r.label}
          </button>
        ))}
        <span className="ml-auto text-xs text-[var(--dim)]">按住左右拖动查看</span>
      </div>
      <div className="mt-2 flex min-h-12 flex-wrap items-baseline gap-x-4 gap-y-0.5" role="status">
        {active && first && (
          <>
            <span className="font-display text-2xl font-bold tabular-nums">{num(active.weight)} kg</span>
            <span className="text-sm text-[var(--dim)]">
              {fmtDateLabel(active.date)} · {active.source === "apple" ? "Apple Health" : "手动记录"}
            </span>
            <span className="text-sm tabular-nums">
              区间变化（{fmtDateLabel(first.date)} → {fmtDateLabel(active.date)}）
              {rangeChange > 0 ? "+" : ""}{rangeChange.toFixed(1)} kg
            </span>
          </>
        )}
      </div>
      <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`}
        className="h-52 w-full touch-pan-y select-none sm:h-60" role="img"
        aria-label={`体重趋势图，可拖动查看：${shown.map((p) => `${fmtDateLabel(p.date)} ${num(p.weight)} 公斤`).join("；")}`}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); scrubTo(e.clientX); }}
        onPointerMove={(e) => { if (e.buttons > 0) scrubTo(e.clientX); }}>
        {gridValues.map((v) => (
          <g key={v}>
            <line x1={padL} x2={W - padR} y1={y(v)} y2={y(v)} stroke="var(--border)" strokeWidth="1" />
            <text x={padL - 8} y={y(v) + 4} textAnchor="end" fontSize="13" fill="var(--dim)">{v.toFixed(1)}</text>
          </g>
        ))}
        <line x1={padL} x2={W - padR} y1={y(avg)} y2={y(avg)}
          stroke="var(--dim)" strokeWidth="1" strokeDasharray="5 5" opacity="0.6" />
        <polygon points={area} fill="var(--protein)" opacity="0.12" />
        <polyline points={line} fill="none" stroke="var(--protein)" strokeWidth="3"
          strokeLinejoin="round" strokeLinecap="round" />
        {maLine && (
          <polyline points={maLine} fill="none" stroke="var(--carbs)" strokeWidth="2"
            strokeDasharray="6 4" strokeLinejoin="round" strokeLinecap="round" opacity="0.9" />
        )}
        {shown.length <= 40 && shown.map((p, i) => (
          <circle key={p.date} cx={x(p.date)} cy={y(p.weight)}
            r={active && p.date === active.date ? 6 : 3.5}
            fill={p.source === "manual" ? "var(--fat)" : "var(--protein)"}
            stroke="var(--surface)" strokeWidth="2"
            opacity={scrub == null || i === scrub ? 1 : 0.55} />
        ))}
        {tickIdx.map((i) => {
          const p = shown[i];
          return p ? (
            <text key={p.date} x={x(p.date)} y={H - 10}
              textAnchor={i === 0 ? "start" : i === shown.length - 1 ? "end" : "middle"}
              fontSize="13" fill="var(--dim)">{dateTick(p.date)}</text>
          ) : null;
        })}
      </svg>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--dim)] tabular-nums">
        <span>区间平均 {avg.toFixed(1)} kg（有效 {shown.length} 天）</span>
        <span>最低 {num(min)} · 最高 {num(max)} kg</span>
        {maLine && <span><span style={{ color: "var(--carbs)" }}>- -</span> 7 次均线</span>}
        <span><span className="text-[var(--protein)]">●</span> Apple Health　<span className="text-[var(--fat)]">●</span> 手动</span>
      </div>
    </div>
  );
}

const EnergyTrend = memo(function EnergyTrend({
  days, healthDays, date, today, onPickDate,
}: {
  days: Dashboard["days"]; healthDays: HealthDay[];
  date: string; today: string; onPickDate: (d: string) => void;
}) {
  const [range, setRange] = useState<7 | 30>(30);
  const expenditure = new Map(healthDays.map((h) => [h.date, h.totalKcal]));
  const rows = days.slice(-range).map((d) => {
    const total = expenditure.get(d.date);
    const diff = total != null ? Math.round(d.kcal - total) : null;
    return { ...d, total: total ?? null, diff, inProgress: d.date === today };
  });
  const maxValue = Math.max(1, ...rows.map((r) => Math.max(r.kcal, r.total ?? 0)));
  const barColor = (diff: number | null) =>
    diff == null ? "var(--dim)" : Math.abs(diff) <= 50 ? "var(--carbs)" : diff > 0 ? "var(--fat)" : "var(--protein)";
  const selected = rows.find((r) => r.date === date);
  return (
    <section className="rounded-[18px] border border-[var(--border)] bg-[var(--surface)] px-5 py-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-lg font-semibold">热量趋势（已结算日 + 今天进行中）</h3>
        <div className="flex gap-2" role="group" aria-label="热量趋势范围">
          {([7, 30] as const).map((r) => (
            <button key={r} type="button" aria-pressed={range === r}
              className={`rounded-full px-3.5 py-1.5 text-sm ${range === r
                ? "bg-[var(--hero)] font-semibold text-[var(--hero-text)]"
                : "border border-[var(--border)] text-[var(--dim)]"}`}
              onClick={() => setRange(r)}>近{r}天</button>
          ))}
        </div>
      </div>
      <div className="mt-4 flex items-end gap-1.5" role="group" aria-label="近几日摄入，点柱子看那天明细">
        {rows.map((d) => (
          <button key={d.date} type="button"
            aria-label={`查看 ${fmtDateLabel(d.date)}，摄入 ${Math.round(d.kcal)} 千卡${d.inProgress ? "，进行中" : ""}${d.total != null ? `，消耗 ${Math.round(d.total)} 千卡` : "，无消耗数据"}`}
            aria-pressed={d.date === date}
            className="flex min-w-0 flex-1 flex-col items-center gap-1"
            onClick={() => onPickDate(d.date)}>
            <span className={`text-xs tabular-nums ${d.date === date ? "font-bold" : "text-[var(--dim)]"}`}>
              {rows.length <= 14 ? Math.round(d.kcal) : ""}
            </span>
            <span className="relative flex h-24 w-full max-w-10 items-end">
              <span className="w-full rounded-t-lg"
                style={{
                  height: `${Math.max(6, (d.kcal / maxValue) * 96)}px`,
                  ...(d.inProgress
                    ? { background: "transparent", border: `2px solid ${barColor(d.diff)}` }
                    : { background: barColor(d.diff), opacity: d.date === date ? 1 : 0.6 }),
                }} />
              {d.total != null && (
                <span aria-hidden className="absolute right-[-3px] left-[-3px] h-[2px] rounded bg-[var(--text)] opacity-70"
                  style={{ bottom: `${(d.total / maxValue) * 96}px` }} />
              )}
            </span>
            <span className={`text-xs ${d.date === date ? "font-bold" : "text-[var(--dim)]"}`}>
              {d.inProgress ? "进行中" : `${Number(d.date.slice(5, 7))}/${Number(d.date.slice(8, 10))}`}
            </span>
          </button>
        ))}
      </div>
      <p className="mt-3 text-xs leading-5 text-[var(--dim)]">
        实心柱 = 已结算日的摄入，空心柱 = 今天（进行中，未纳入均值），横线 = 当日总消耗。点柱子看那天。
      </p>
      {selected && (
        <p className="mt-2 rounded-[12px] bg-[var(--bg)] px-3 py-2 text-sm tabular-nums" role="status">
          {fmtDateLabel(selected.date)}{selected.inProgress ? "（进行中）" : ""}：
          摄入 {Math.round(selected.kcal)} kcal · {selected.mealCount} 餐 ·
          蛋白质 {num(round1(selected.protein))}g · 脂肪 {num(round1(selected.fat))}g · 碳水 {num(round1(selected.carbs))}g
          {selected.total != null && selected.diff != null ? (
            <>
              {" · "}消耗 {Math.round(selected.total)} kcal ·{" "}
              <strong style={{ color: energyBalance(selected.diff).color }}>
                {energyBalance(selected.diff).label} {energyBalance(selected.diff).value}
              </strong>
            </>
          ) : " · 无消耗数据"}
        </p>
      )}
    </section>
  );
});

type SleepNight = Dashboard["sleepHistory"][number];
const SLEEP_STAGES = [
  { key: "deepMinutes", label: "深睡", color: "var(--sleep-deep)" },
  { key: "coreMinutes", label: "核心", color: "var(--sleep-core)" },
  { key: "remMinutes", label: "快速眼动", color: "var(--sleep-rem)" },
  { key: "awakeMinutes", label: "清醒", color: "var(--sleep-awake)" },
] as const;

const SleepSection = memo(function SleepSection({
  sleepHistory, date, today, onPickDate,
}: {
  sleepHistory: SleepNight[]; date: string; today: string;
  onPickDate: (d: string) => void;
}) {
  const [range, setRange] = useState<7 | 30>(7);
  const nights = sleepHistory.slice(-range);
  const focus = nights.find((n) => n.date === date) ?? nights[nights.length - 1];
  const avg = nights.length ? nights.reduce((s, n) => s + n.sleepMinutes, 0) / nights.length : 0;
  const maxTotal = Math.max(1, ...nights.map((n) => n.sleepMinutes + (n.awakeMinutes ?? 0)));
  const stageTotal = focus ? SLEEP_STAGES.reduce((s, st) => s + (focus[st.key] ?? 0), 0) : 0;
  return (
    <section aria-label="睡眠" className="rounded-[18px] border border-[var(--border)] bg-[var(--surface)] px-5 py-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">
          <span aria-hidden className="mr-1.5 text-[var(--sleep-core)]">☾</span>睡眠
        </h2>
        <div className="flex items-center gap-2">
          <span className="text-xs text-[var(--dim)]">Apple Health · 按醒来日归属</span>
          {([7, 30] as const).map((r) => (
            <button key={r} type="button" aria-pressed={range === r}
              className={`rounded-full px-3 py-1.5 text-sm ${range === r
                ? "bg-[var(--hero)] font-semibold text-[var(--hero-text)]"
                : "border border-[var(--border)] text-[var(--dim)]"}`}
              onClick={() => setRange(r)}>{r}晚</button>
          ))}
        </div>
      </div>
      {!focus ? (
        <p className="mt-4 text-sm leading-6 text-[var(--dim)]">
          还没有睡眠数据。点上面「刷新」，会把 Apple Health 的睡眠同步进来。
        </p>
      ) : (
        <>
          <div className="mt-4 flex flex-wrap items-end gap-x-8 gap-y-3">
            <div>
              <div className="text-xs text-[var(--dim)]">
                {focus.date === today ? "昨晚" : fmtDateLabel(focus.date)} · 睡着
              </div>
              <div className="font-display mt-1 text-4xl leading-none font-bold tabular-nums">
                {fmtDuration(focus.sleepMinutes)}
              </div>
              {(focus.bedtime || focus.wakeTime) && (
                <div className="mt-1.5 text-xs text-[var(--dim)] tabular-nums">
                  {focus.bedtime || "—"} 入睡 · {focus.wakeTime || "—"} 醒来
                </div>
              )}
            </div>
            <div className="flex gap-6 pb-0.5">
              <div>
                <div className="text-xs text-[var(--dim)]">平均（有效 {nights.length} 晚）</div>
                <div className="font-display mt-1 text-xl font-semibold tabular-nums">{fmtDuration(avg)}</div>
              </div>
              {focus.deepMinutes != null && (
                <div>
                  <div className="text-xs text-[var(--dim)]">深睡</div>
                  <div className="font-display mt-1 text-xl font-semibold tabular-nums">
                    {fmtDuration(focus.deepMinutes)}
                  </div>
                </div>
              )}
            </div>
          </div>
          {stageTotal > 0 && (
            <div className="mt-4">
              <div className="flex h-3 w-full overflow-hidden rounded-full" role="img"
                aria-label={`睡眠分期：${SLEEP_STAGES.filter((s) => (focus[s.key] ?? 0) > 0)
                  .map((s) => `${s.label} ${fmtDuration(focus[s.key] ?? 0)}`).join("，")}`}>
                {SLEEP_STAGES.map((s) => {
                  const v = focus[s.key] ?? 0;
                  return v > 0 ? (
                    <div key={s.key} style={{ width: `${(v / stageTotal) * 100}%`, background: s.color }} />
                  ) : null;
                })}
              </div>
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--dim)] tabular-nums">
                {SLEEP_STAGES.map((s) => {
                  const v = focus[s.key];
                  return v != null && v > 0 ? (
                    <span key={s.key}>
                      <i className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: s.color }} />
                      {s.label} {fmtDuration(v)}
                    </span>
                  ) : null;
                })}
              </div>
            </div>
          )}
          {nights.length > 1 && (
            <div className="relative mt-5">
              <div aria-hidden className="absolute right-0 left-0 border-t border-dashed border-[var(--dim)] opacity-50"
                style={{ bottom: `${28 + (avg / maxTotal) * 112}px` }} />
              <div className="flex items-end gap-1.5" role="group" aria-label="最近几晚睡眠时长，点柱子看那天">
                {nights.map((n) => {
                  const total = n.sleepMinutes + (n.awakeMinutes ?? 0);
                  const hasStages = SLEEP_STAGES.some((s) => (n[s.key] ?? 0) > 0);
                  return (
                    <button key={n.date} type="button"
                      aria-label={`查看 ${fmtDateLabel(n.date)}，睡了 ${fmtDuration(n.sleepMinutes)}`}
                      aria-pressed={n.date === focus.date}
                      className="flex min-w-0 flex-1 flex-col items-center gap-1"
                      onClick={() => onPickDate(n.date)}>
                      <span className={`text-xs tabular-nums ${n.date === focus.date ? "font-bold" : "text-[var(--dim)]"}`}>
                        {nights.length <= 14 ? (n.sleepMinutes / 60).toFixed(1) : ""}
                      </span>
                      <span className="flex w-full max-w-9 flex-col-reverse overflow-hidden rounded-md"
                        style={{
                          height: `${Math.max(8, (total / maxTotal) * 112)}px`,
                          opacity: n.date === focus.date ? 1 : 0.75,
                        }}>
                        {hasStages ? SLEEP_STAGES.map((s) => {
                          const v = n[s.key] ?? 0;
                          return v > 0 ? (
                            <span key={s.key} style={{ height: `${(v / total) * 100}%`, background: s.color }} />
                          ) : null;
                        }) : (
                          <span className="h-full w-full" style={{ background: "var(--sleep-core)" }} />
                        )}
                      </span>
                      <span className={`text-xs tabular-nums ${n.date === focus.date ? "font-bold" : "text-[var(--dim)]"}`}>
                        {n.date === today ? "今天" : `${Number(n.date.slice(8, 10))}日`}
                      </span>
                    </button>
                  );
                })}
              </div>
              <p className="mt-2 text-xs text-[var(--dim)]">
                柱上数字为睡着小时数，虚线是有效 {nights.length} 晚的平均 · 点柱子看那天
              </p>
            </div>
          )}
        </>
      )}
    </section>
  );
});

function mean(vals: number[]): number | null {
  return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
}

function ReviewSection({
  data, date, today, onPickDate, onToast, onChanged, onOpenSummary,
}: {
  data: Dashboard; date: string; today: string;
  onPickDate: (d: string) => void; onToast: (t: Toast) => void;
  onChanged: () => void; onOpenSummary: () => void;
}) {
  const [range, setRange] = useState<7 | 30>(7);
  const [report, setReport] = useState("");
  // Trend page: rolling window that may include today (display only).
  // Weekly report (PRD p.6): previous 7 complete calendar days in Beijing
  // time, generation day excluded from every coverage count.
  // A diet day counts as complete only when 早餐+午餐+晚餐 are all recorded
  // and no meal is still 待估; a day with some meals but a missing main meal
  // is 不完整 (漏记/未记全) and never enters intake means or the protein
  // denominator. No-record days enter nothing; health-only days count
  // toward health coverage only.
  const isCompleteDay = (d: Dashboard["days"][number]) =>
    !d.hasPendingEstimate
    && ["早餐", "午餐", "晚餐"].every((t) => d.mealTypes.includes(t));
  const since = shiftDate(today, -range);
  const settledDays = data.days.filter((d) => d.date < today && d.date >= since);
  const completeDays = settledDays.filter(isCompleteDay);
  const incompleteDays = settledDays.filter((d) => !isCompleteDay(d));
  const healthInRange = data.healthDays.filter((h) => h.date >= since && h.date <= today);
  const settledHealth = healthInRange.filter((h) => h.date < today);
  const sleepInRange = data.sleepHistory.filter((n) => n.date >= since && n.date <= today);
  const sleepAvg = mean(sleepInRange.map((n) => n.sleepMinutes));
  const rhr = healthInRange.filter((h) => h.restingHr != null);
  const hrv = healthInRange.filter((h) => h.hrvMs != null);
  const intakeAvg = mean(completeDays.map((d) => d.kcal));
  const expendAvg = mean(settledHealth.map((h) => h.totalKcal));
  // Intake-vs-expenditure gap: same batch of dates only (complete diet day
  // AND health day), never a subtraction of two different-denominator means.
  const healthByDateAll = new Map(data.healthDays.map((h) => [h.date, h]));
  const pairedDays = completeDays.filter((d) => healthByDateAll.has(d.date));
  const pairedGapAvg = mean(pairedDays.map(
    (d) => d.kcal - (healthByDateAll.get(d.date)?.totalKcal ?? 0)));
  const proteinGoal = data.target.proteinMin ?? 100;
  const proteinDays = completeDays.filter((d) => d.protein >= proteinGoal).length;
  const weightPts = useMemo(() => {
    const byDate = new Map<string, number>();
    for (const h of data.weightHistory) if (h.weightKg != null) byDate.set(h.date, h.weightKg);
    for (const r of data.bodyRecords) if (r.weightKg != null) byDate.set(r.date, r.weightKg);
    return [...byDate.entries()].map(([d, w]) => ({ date: d, weight: w }))
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [data.weightHistory, data.bodyRecords]);
  const last7w = weightPts.filter((p) => p.date > shiftDate(today, -7));
  const weightMean7 = mean(last7w.map((p) => p.weight));
  const healthByDate = healthByDateAll;
  const activeDays = completeDays.filter((d) => {
    const h = healthByDate.get(d.date);
    return h != null && (h.exerciseMinutes >= 30 || h.activeKcal >= 400);
  });
  const quietDays = completeDays.filter((d) => !activeDays.includes(d));
  const logsInRange = data.dailyLogs.filter((l) => l.date >= since);
  const waterAvg = mean(logsInRange.filter((l) => l.waterMl != null).map((l) => l.waterMl ?? 0));
  const fiberAvg = mean(logsInRange.filter((l) => l.fiberG != null).map((l) => l.fiberG ?? 0));

  const buildWeekly = () => {
    // Friday weekly report: previous 7 complete Beijing calendar days,
    // [today-7, today-1]; the generation day is excluded everywhere.
    const wStart = shiftDate(today, -7);
    const wEnd = shiftDate(today, -1);
    const inWeek = (d: string) => d >= wStart && d <= wEnd;
    const wDiet = data.days.filter((d) => inWeek(d.date));
    const wComplete = wDiet.filter(isCompleteDay);
    const wIncomplete = wDiet.filter((d) => !isCompleteDay(d));
    const wHealth = data.healthDays.filter((h) => inWeek(h.date));
    const wSleep = data.sleepHistory.filter((n) => inWeek(n.date));
    const wRhr = wHealth.filter((h) => h.restingHr != null);
    const wHrv = wHealth.filter((h) => h.hrvMs != null);
    const wIntakeAvg = mean(wComplete.map((d) => d.kcal));
    const wExpendAvg = mean(wHealth.map((h) => h.totalKcal));
    const wPaired = wComplete.filter((d) => healthByDateAll.has(d.date));
    const wGapAvg = mean(wPaired.map(
      (d) => d.kcal - (healthByDateAll.get(d.date)?.totalKcal ?? 0)));
    const wProteinDays = wComplete.filter((d) => d.protein >= proteinGoal).length;
    const wSleepAvg = mean(wSleep.map((n) => n.sleepMinutes));
    const obs = wProteinDays < wComplete.length
      ? `蛋白质达标 ${wProteinDays}/${wComplete.length} 天（下限 ${num(proteinGoal)}g）`
      : wSleepAvg != null && wSleepAvg < 420
        ? `睡眠平均 ${fmtDuration(wSleepAvg)}（有效 ${wSleep.length} 晚）`
        : `完整日平均摄入 ${wIntakeAvg != null ? Math.round(wIntakeAvg) : "—"} kcal`;
    const action = wProteinDays < wComplete.length
      ? "下周行动：每餐先定蛋白质来源，晚餐前看剩余克数再选菜。"
      : wSleepAvg != null && wSleepAvg < 420
        ? "下周行动：固定上床时间，提前 30 分钟放下手机。"
        : "下周行动：保持现在的记录节奏，训练日提前切模板。";
    setReport([
      `周报 ${wStart} 至 ${wEnd}（此前七个完整自然日，北京时间；生成日 ${today} 不计入）`,
      `覆盖：饮食完整日 ${wComplete.length} 天${wIncomplete.length ? `、不完整日 ${wIncomplete.length} 天（${wIncomplete.map((d) => d.date.slice(5)).join("、")}，不计入摄入均值与达标分母）` : ""}、睡眠有效 ${wSleep.length} 晚、健康数据 ${wHealth.length} 天`,
      `平均摄入 ${wIntakeAvg != null ? `${Math.round(wIntakeAvg)} kcal（完整日 ${wComplete.length} 天）` : "数据不足"} · 平均消耗 ${wExpendAvg != null ? `${Math.round(wExpendAvg)} kcal（健康 ${wHealth.length} 天）` : "数据不足"} · 同批 ${wPaired.length} 天平均差值（摄入−消耗）${wGapAvg != null ? `${wGapAvg > 0 ? "+" : ""}${Math.round(wGapAvg)} kcal` : "无同批日期"} · 蛋白质达标 ${wProteinDays}/${wComplete.length} 天`,
      `睡眠平均 ${wSleepAvg != null ? fmtDuration(wSleepAvg) : "无数据"} · 静息心率 ${wRhr.length ? `${num(round1(mean(wRhr.map((h) => h.restingHr ?? 0)) ?? 0))} bpm（${wRhr.length} 天）` : "无数据"} · HRV ${wHrv.length ? `约 ${Math.round(mean(wHrv.map((h) => h.hrvMs ?? 0)) ?? 0)} ms（${wHrv.length} 天）` : "无数据"}`,
      `值得注意的一条：${obs}。`,
      action,
      "（完整日 = 早午晚三餐齐全且无待估餐；只展示相关变化，不作医学诊断）",
    ].join("\n"));
  };

  return (
    <section aria-label="身体趋势与复盘" className="rounded-[18px] border border-[var(--border)] bg-[var(--surface)] px-5 py-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">复盘</h2>
        <div className="flex gap-2" role="group" aria-label="复盘范围">
          {([7, 30] as const).map((r) => (
            <button key={r} type="button" aria-pressed={range === r}
              className={`rounded-full px-3.5 py-1.5 text-sm ${range === r
                ? "bg-[var(--hero)] font-semibold text-[var(--hero-text)]"
                : "border border-[var(--border)] text-[var(--dim)]"}`}
              onClick={() => setRange(r)}>近{r}天</button>
          ))}
        </div>
      </div>
      <dl className="mt-4 space-y-3 text-sm leading-6">
        <div>
          <dt className="font-semibold">近期恢复如何</dt>
          <dd className="text-[var(--dim)] tabular-nums">
            睡眠平均 {sleepAvg != null ? fmtDuration(sleepAvg) : "无数据"}（有效 {sleepInRange.length} 晚）
            {" · "}静息心率 {rhr.length ? `${num(round1(mean(rhr.map((h) => h.restingHr ?? 0)) ?? 0))} bpm（${rhr.length} 天）` : "无数据"}
            {" · "}HRV {hrv.length ? `约 ${Math.round(mean(hrv.map((h) => h.hrvMs ?? 0)) ?? 0)} ms（${hrv.length} 天）` : "无数据"}
            {sleepInRange.length < 3 || rhr.length < 3 ? "。样本不足，暂不下结论，缺测日留空。" : "。与个人历史并列看，单日波动不说明问题。"}
          </dd>
        </div>
        <div>
          <dt className="font-semibold">体重变化是否持续</dt>
          <dd className="text-[var(--dim)] tabular-nums">
            7 日体重均值 {weightMean7 != null ? `${weightMean7.toFixed(1)} kg（有效 ${last7w.length} 天，每天一个代表值）` : "无数据"}
            {" · "}完整日平均摄入 {intakeAvg != null ? `${Math.round(intakeAvg)} kcal（完整日 ${completeDays.length} 天${incompleteDays.length ? `，不完整 ${incompleteDays.length} 天不计` : ""}）` : "无完整记录日"}
            {" · "}平均消耗 {expendAvg != null ? `${Math.round(expendAvg)} kcal（健康 ${settledHealth.length} 天）` : "无数据"}
            {pairedGapAvg != null ? ` · 同批 ${pairedDays.length} 天平均差值（摄入−消耗）${pairedGapAvg > 0 ? "+" : ""}${Math.round(pairedGapAvg)} kcal` : ""}
            。今天未结束，不纳入均值；完整日 = 早午晚三餐齐全且无待估餐。
          </dd>
        </div>
        <div>
          <dt className="font-semibold">训练日吃得如何</dt>
          <dd className="text-[var(--dim)] tabular-nums">
            高活动日 {activeDays.length} 天，平均摄入 {mean(activeDays.map((d) => d.kcal)) != null
              ? `${Math.round(mean(activeDays.map((d) => d.kcal)) ?? 0)} kcal` : "—"}
            {" · "}其他日 {quietDays.length} 天，平均 {mean(quietDays.map((d) => d.kcal)) != null
              ? `${Math.round(mean(quietDays.map((d) => d.kcal)) ?? 0)} kcal` : "—"}
            {" · "}蛋白质达标 {proteinDays}/{completeDays.length} 天（下限 {num(proteinGoal)}g，分母为完整日）
          </dd>
          {settledDays.length > 0 && (
            <dd className="mt-1 flex flex-wrap gap-1.5">
              {settledDays.slice(-10).map((d) => {
                const missing = ["早餐", "午餐", "晚餐"]
                  .filter((t) => !d.mealTypes.includes(t));
                const incomplete = !isCompleteDay(d);
                return (
                  <button key={d.date} type="button"
                    className="rounded-full border border-[var(--border)] px-3 py-1.5 text-xs tabular-nums"
                    aria-label={`回查 ${fmtDateLabel(d.date)} 的训练和餐次${incomplete
                      ? `，不完整日${missing.length ? `，无${missing.join("、")}记录` : "，有餐次待估"}，不进完整日均值`
                      : ""}`}
                    onClick={() => onPickDate(d.date)}>
                    {Number(d.date.slice(5, 7))}/{Number(d.date.slice(8, 10))} · {Math.round(d.kcal)}
                    {incomplete ? ` · ${missing.length ? `无${missing.join("、")}` : "待估"}` : ""}
                  </button>
                );
              })}
            </dd>
          )}
        </div>
      </dl>

      <details className="mt-4 rounded-[14px] border border-[var(--border)] px-4 py-3">
        <summary className="cursor-pointer font-semibold">饮水、纤维与消化记录（默认收起）</summary>
        <p className="mt-2 text-sm text-[var(--dim)] tabular-nums">
          近 {range} 天已填 {logsInRange.length} 天
          {waterAvg != null ? ` · 饮水平均 ${Math.round(waterAvg)} ml/天` : ""}
          {fiberAvg != null ? ` · 纤维平均 ${num(round1(fiberAvg))} g/天` : ""}
          。未填和「明确无出血」分开记录，敏感信息不进通知预览。
        </p>
        <DailyLogForm key={date} data={data} date={date}
          onSaved={() => { onToast({ msg: "已保存消化记录" }); onChanged(); }} />
      </details>

      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" className="rounded-full border border-[var(--border)] px-4 py-2 text-sm"
          onClick={onOpenSummary}>
          {date === today ? "今日总结（日报）" : `${fmtDateLabel(date)}日报`}
        </button>
        <button type="button" className="rounded-full border border-[var(--border)] px-4 py-2 text-sm"
          onClick={() => onPickDate(shiftDate(today, -1))}>
          查看昨日（日报）
        </button>
        <button type="button" className="rounded-full bg-[var(--hero)] px-4 py-2 text-sm font-semibold text-[var(--hero-text)]"
          onClick={buildWeekly}>
          生成周报（此前7个完整日）
        </button>
      </div>
      {report && (
        <div className="mt-3">
          <pre className="whitespace-pre-wrap rounded-[14px] bg-[var(--bg)] px-4 py-3 font-sans text-sm leading-6">{report}</pre>
          <button type="button" className="mt-2 text-sm underline"
            onClick={() => {
              void navigator.clipboard?.writeText(report)
                .then(() => onToast({ msg: "周报已复制" }))
                .catch(() => onToast({ msg: "复制失败，可长按选中文本" }));
            }}>复制周报</button>
          <span className="ml-3 text-xs text-[var(--dim)]">沿用现有提醒安排，这里不重复推送。</span>
        </div>
      )}
    </section>
  );
}

function DailyLogForm({
  data, date, onSaved,
}: {
  data: Dashboard; date: string; onSaved: () => void;
}) {
  const log = data.dailyLog;
  const [water, setWater] = useState(log?.waterMl != null ? String(log.waterMl) : "");
  const [fiber, setFiber] = useState(log?.fiberG != null ? String(log.fiberG) : "");
  const [count, setCount] = useState(log?.bowelCount != null ? String(log.bowelCount) : "");
  const [time, setTime] = useState(log?.bowelTime ?? "");
  const [bleeding, setBleeding] = useState<string>(
    log?.bowelBleeding == null ? "" : log.bowelBleeding ? "yes" : "no");
  const [error, setError] = useState("");
  const parse = (v: string) => (v.trim() === "" ? null : Number(v));
  const save = useMutation({
    mutationFn: () => api.saveDailyLog({
      date, waterMl: parse(water), fiberG: parse(fiber),
      bowelCount: parse(count), bowelTime: time.trim(),
      bowelBleeding: bleeding === "" ? null : bleeding === "yes", note: log?.note ?? "",
    }),
    onSuccess: onSaved,
    onError: () => setError("保存失败，检查一下数字再试"),
  });
  const inputCls = "w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 text-base tabular-nums";
  return (
    <form className="mt-3" onSubmit={(e) => { e.preventDefault(); setError(""); save.mutate(); }}>
      <div className="text-sm font-medium">{fmtDateLabel(date)} 的记录</div>
      <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div>
          <label className="text-sm text-[var(--dim)]" htmlFor="log-water">饮水 ml</label>
          <input id="log-water" type="number" inputMode="numeric" value={water}
            className={`${inputCls} mt-1`} onChange={(e) => setWater(e.target.value)} />
        </div>
        <div>
          <label className="text-sm text-[var(--dim)]" htmlFor="log-fiber">纤维 g</label>
          <input id="log-fiber" type="number" inputMode="decimal" value={fiber}
            className={`${inputCls} mt-1`} onChange={(e) => setFiber(e.target.value)} />
        </div>
        <div>
          <label className="text-sm text-[var(--dim)]" htmlFor="log-count">排便次数</label>
          <input id="log-count" type="number" inputMode="numeric" value={count}
            className={`${inputCls} mt-1`} onChange={(e) => setCount(e.target.value)} />
        </div>
        <div>
          <label className="text-sm text-[var(--dim)]" htmlFor="log-time">排便时间</label>
          <input {...FIELDS.saveDailyLog.bowelTime} id="log-time" value={time} placeholder="08:30"
            className={`${inputCls} mt-1`} onChange={(e) => setTime(e.target.value)} />
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2" role="group" aria-label="是否出血">
        <span className="text-sm">是否出血</span>
        {([["", "未填"], ["no", "明确无"], ["yes", "有"]] as const).map(([v, label]) => (
          <button key={label} type="button" aria-pressed={bleeding === v}
            className={`rounded-full px-4 py-2 text-sm ${bleeding === v
              ? "bg-[var(--hero)] font-semibold text-[var(--hero-text)]"
              : "border border-[var(--border)]"}`}
            onClick={() => setBleeding(v)}>{label}</button>
        ))}
        <button type="submit" disabled={save.isPending}
          className="ml-auto min-h-11 rounded-full bg-[var(--hero)] px-5 font-semibold text-[var(--hero-text)] disabled:opacity-50">
          {save.isPending ? "保存中…" : "保存"}
        </button>
      </div>
      {error && <p role="alert" className="mt-2 text-sm" style={{ color: "var(--fat)" }}>{error}</p>}
    </form>
  );
}

function SummarySheet({
  data, date, isToday, onClose, onToast,
}: {
  data: Dashboard; date: string; isToday: boolean;
  onClose: () => void; onToast: (t: Toast) => void;
}) {
  const t = data.totals;
  const target = data.target;
  const health = data.health;
  const sleep = data.sleepHistory.find((n) => n.date === date);
  const diff = health ? Math.round(t.kcal - health.totalKcal) : null;
  const lines = [
    `${fmtDateLabel(date)}${isToday ? "（进行中）" : ""} 日报`,
    `餐次 ${data.meals.length} 餐：${data.meals.map((m) => `${m.mealType} ${Math.round(m.kcal)}`).join("、") || "无记录"}`,
    `摄入约 ${Math.round(t.kcal)} kcal${target.kcal != null ? ` / 预算 ${num(target.kcal)}（${t.kcal > target.kcal ? `超 ${Math.round(t.kcal - target.kcal)}` : `剩余 ${Math.round(target.kcal - t.kcal)}`}）` : "（未设热量目标）"}`,
    `蛋白质 ${num(round1(t.protein))}g${target.proteinMin != null ? ` / 下限 ${num(target.proteinMin)}g（${t.protein >= target.proteinMin ? "已达标" : `还差 ${num(round1(target.proteinMin - t.protein))}g`}）` : ""}`,
    `脂肪 ${num(round1(t.fat))}g${target.fatMax != null ? ` / 上限 ${num(target.fatMax)}g` : ""} · 碳水 ${num(round1(t.carbs))}g${target.carbsMax != null ? ` / 上限 ${num(target.carbsMax)}g` : ""}`,
    health ? `消耗 ${Math.round(health.totalKcal)} kcal（活动 ${Math.round(health.activeKcal)} + 静息 ${Math.round(health.basalKcal)}）· ${isToday ? "截至当前差值" : "当日差值"} ${diff != null && diff > 0 ? "+" : ""}${diff ?? "—"} kcal · 步数 ${health.steps.toLocaleString("zh-CN")}` : "无 Apple Health 数据",
    sleep ? `睡眠 ${fmtDuration(sleep.sleepMinutes)}（${sleep.bedtime || "—"}–${sleep.wakeTime || "—"}）` : "无睡眠记录",
    data.pendingEstimate ? "有餐次待估，统计不全。" : "",
    "建议：下一餐先看蛋白质剩余与脂肪余量再选，试算确认后才记账。",
  ].filter(Boolean).join("\n");
  return (
    <Sheet label={isToday ? "今日总结" : `${fmtDateLabel(date)}日报`} onClose={onClose}>
      <pre className="whitespace-pre-wrap font-sans text-base leading-7">{lines}</pre>
      <button type="button" className="mt-4 min-h-12 w-full rounded-full bg-[var(--hero)] font-semibold text-[var(--hero-text)]"
        onClick={() => {
          void navigator.clipboard?.writeText(lines)
            .then(() => onToast({ msg: "日报已复制" }))
            .catch(() => onToast({ msg: "复制失败，可长按选中文本" }));
        }}>复制日报</button>
      <p className="mt-2 text-xs text-[var(--dim)]">与看板共用同一份数据；沿用现有提醒安排，不重复推送。</p>
    </Sheet>
  );
}

function TargetSheet({
  data, date, isToday, onClose, onChanged,
}: {
  data: Dashboard; date: string; isToday: boolean;
  onClose: () => void; onChanged: (msg: string) => void;
}) {
  const target = data.target;
  const [kcal, setKcal] = useState(target.kcal != null ? String(target.kcal) : "");
  const [protein, setProtein] = useState(target.proteinMin != null ? String(target.proteinMin) : "100");
  const [fat, setFat] = useState(target.fatMax != null ? String(target.fatMax) : "");
  const [carbs, setCarbs] = useState(target.carbsMax != null ? String(target.carbsMax) : "");
  const [editingTemplate, setEditingTemplate] = useState<Template | null>(null);
  const [error, setError] = useState("");
  const w = latestWeight(data);
  const parse = (v: string) => (v.trim() === "" ? null : Number(v));
  const inputCls = "w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 text-base tabular-nums";
  const run = async (fn: () => Promise<unknown>, msg: string) => {
    try { await fn(); onChanged(msg); }
    catch { setError("保存失败，检查一下数字再试"); }
  };
  const fields: Array<[string, string, (v: string) => void, string]> = [
    ["热量预算 kcal", kcal, setKcal, "target-kcal"],
    ["蛋白质下限 g", protein, setProtein, "target-protein"],
    ["脂肪上限 g", fat, setFat, "target-fat"],
    ["碳水上限 g", carbs, setCarbs, "target-carbs"],
  ];
  return (
    <Sheet label="目标设置" onClose={onClose}>
      <p className="text-sm leading-6 text-[var(--dim)]">
        优先用当天手动设置，其次用选定的模板；历史日期保留自己的快照，不跟随今天重算。
        热量和脂肪没确认前留空，只显示摄入。活动消耗不自动叠加到预算。
      </p>
      <h3 className="mt-5 font-semibold">{isToday ? "今天" : fmtDateLabel(date)}的目标</h3>
      <div className="mt-2 grid grid-cols-2 gap-3">
        {fields.map(([label, value, set, id]) => (
          <div key={id}>
            <label className="text-sm text-[var(--dim)]" htmlFor={id}>{label}</label>
            <input id={id} type="number" inputMode="decimal" value={value} placeholder="未配置留空"
              className={`${inputCls} mt-1`} onChange={(e) => set(e.target.value)} />
          </div>
        ))}
      </div>
      {w && (
        <p className="mt-2 text-sm text-[var(--dim)]">
          日常低活动碳水参考：参考体重 {num(w.weight)} kg（{fmtDateLabel(w.date)} · {w.source}）× 3g/kg
          = {Math.round(w.weight * 3)}g
          <button type="button" className="ml-2 underline"
            onClick={() => setCarbs(String(Math.round(w.weight * 3)))}>
            填入碳水上限
          </button>
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className="min-h-11 rounded-full bg-[var(--hero)] px-5 font-semibold text-[var(--hero-text)]"
          onClick={() => void run(() => api.setDailyTarget({
            date, templateId: target.templateId, kcal: parse(kcal),
            proteinMin: parse(protein), fatMax: parse(fat), carbsMax: parse(carbs), note: "",
          }), "已保存当天目标快照")}>
          保存为当天目标
        </button>
        {target.source === "manual" && (
          <button type="button" className="min-h-11 rounded-full border border-[var(--border)] px-5"
            onClick={() => void run(() => api.clearDailyTarget({ date }), "已清除当天手动目标，改用模板")}>
            清除手动目标
          </button>
        )}
      </div>

      <h3 className="mt-6 font-semibold">目标模板</h3>
      {data.templates.length === 0 && (
        <p className="mt-2 text-sm text-[var(--dim)]">模板还没初始化，稍后刷新再看。</p>
      )}
      <ul className="mt-2 space-y-2">
        {data.templates.map((t) => (
          <li key={t.id} className="rounded-[14px] border border-[var(--border)] px-3 py-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="min-w-0 flex-1">
                <span className="font-medium">{t.name}</span>
                {data.selectedTemplateId === t.id && (
                  <span className="ml-2 rounded-full bg-[var(--hero)] px-2 py-0.5 text-xs text-[var(--hero-text)]">使用中</span>
                )}
                <div className="text-xs text-[var(--dim)] tabular-nums">
                  {t.kcal != null ? `${num(t.kcal)} kcal` : "热量未配置"}
                  {" · "}蛋白质 ≥{t.proteinMin != null ? `${num(t.proteinMin)}g` : "—"}
                  {" · "}脂肪 {t.fatMax != null ? `≤${num(t.fatMax)}g` : "未配置"}
                  {" · "}碳水 {t.carbsMax != null ? `≤${num(t.carbsMax)}g` : "未配置"}
                </div>
              </div>
              <button type="button" className="rounded-full border border-[var(--border)] px-3.5 py-2 text-sm"
                onClick={() => void run(async () => {
                  await api.selectTemplate({ id: t.id });
                  await api.setDailyTarget({
                    date, templateId: t.id, kcal: t.kcal, proteinMin: t.proteinMin,
                    fatMax: t.fatMax, carbsMax: t.carbsMax, note: "",
                  });
                }, `已切到${t.name}并保存为当天快照`)}>
                用到{isToday ? "今天" : "这一天"}
              </button>
              <button type="button" className="px-2 text-sm text-[var(--dim)] underline"
                aria-label={`编辑模板${t.name}`}
                onClick={() => setEditingTemplate(editingTemplate?.id === t.id ? null : t)}>编辑</button>
              <button type="button" className="px-2 text-sm text-[var(--dim)] underline"
                aria-label={`复制模板${t.name}`}
                onClick={() => void run(() => api.copyTemplate({ id: t.id }), "已复制模板")}>复制</button>
            </div>
            {editingTemplate?.id === t.id && (
              <TemplateEditor template={t}
                onSaved={() => { setEditingTemplate(null); onChanged("已更新模板"); }}
                onError={() => setError("模板保存失败，检查一下数字再试")} />
            )}
          </li>
        ))}
      </ul>

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <span className="text-sm">补剂热量计入当日总量</span>
        <button type="button" aria-pressed={data.supplementCountsKcal}
          className={`rounded-full px-4 py-2 text-sm ${data.supplementCountsKcal
            ? "bg-[var(--hero)] font-semibold text-[var(--hero-text)]" : "border border-[var(--border)]"}`}
          onClick={() => void run(() => api.setSupplementCounts({ counts: true }), "补剂热量计入总量")}>计入</button>
        <button type="button" aria-pressed={!data.supplementCountsKcal}
          className={`rounded-full px-4 py-2 text-sm ${!data.supplementCountsKcal
            ? "bg-[var(--hero)] font-semibold text-[var(--hero-text)]" : "border border-[var(--border)]"}`}
          onClick={() => void run(() => api.setSupplementCounts({ counts: false }), "补剂热量不再计入总量")}>不计</button>
      </div>
      {error && <p role="alert" className="mt-3 text-sm" style={{ color: "var(--fat)" }}>{error}</p>}
    </Sheet>
  );
}

function TemplateEditor({
  template, onSaved, onError,
}: {
  template: Template; onSaved: () => void; onError: () => void;
}) {
  const [name, setName] = useState(template.name);
  const [kcal, setKcal] = useState(template.kcal != null ? String(template.kcal) : "");
  const [protein, setProtein] = useState(template.proteinMin != null ? String(template.proteinMin) : "");
  const [fat, setFat] = useState(template.fatMax != null ? String(template.fatMax) : "");
  const [carbs, setCarbs] = useState(template.carbsMax != null ? String(template.carbsMax) : "");
  const parse = (v: string) => (v.trim() === "" ? null : Number(v));
  const inputCls = "w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 text-base tabular-nums";
  const fields: Array<[string, string, (v: string) => void]> = [
    ["热量 kcal", kcal, setKcal], ["蛋白质下限 g", protein, setProtein],
    ["脂肪上限 g", fat, setFat], ["碳水上限 g", carbs, setCarbs],
  ];
  return (
    <form className="mt-3 border-t border-[var(--border)] pt-3" onSubmit={(e) => {
      e.preventDefault();
      void api.updateTemplate({
        id: template.id, name: name.trim() || template.name,
        kcal: parse(kcal), proteinMin: parse(protein),
        fatMax: parse(fat), carbsMax: parse(carbs),
      }).then(onSaved).catch(onError);
    }}>
      <label className="block text-sm text-[var(--dim)]" htmlFor={`tpl-name-${template.id}`}>模板名</label>
      <input {...FIELDS.updateTemplate.name} id={`tpl-name-${template.id}`} value={name}
        className={`${inputCls} mt-1`} onChange={(e) => setName(e.target.value)} />
      <div className="mt-3 grid grid-cols-2 gap-3">
        {fields.map(([label, value, set]) => (
          <div key={label}>
            <label className="text-sm text-[var(--dim)]" htmlFor={`tpl-${template.id}-${label}`}>{label}</label>
            <input id={`tpl-${template.id}-${label}`} type="number" inputMode="decimal" value={value}
              placeholder="未配置留空" className={`${inputCls} mt-1`}
              onChange={(e) => set(e.target.value)} />
          </div>
        ))}
      </div>
      <button type="submit" className="mt-3 min-h-11 rounded-full bg-[var(--hero)] px-5 font-semibold text-[var(--hero-text)]">
        保存模板
      </button>
    </form>
  );
}

function TrialSheet({
  mealType, date, totals, target, favorites, onClose, onConfirmed,
}: {
  mealType: MealType; date: string; totals: Dashboard["totals"]; target: Target;
  favorites: Favorite[]; onClose: () => void; onConfirmed: (msg: string) => void;
}) {
  const [description, setDescription] = useState("");
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [scales, setScales] = useState<Record<number, number>>({});
  const [showScale, setShowScale] = useState<Record<number, boolean>>({});
  const [error, setError] = useState("");
  const [manual, setManual] = useState({ name: "", kcal: "", protein: "", fat: "", carbs: "" });
  const keys = useRef<Record<number, string>>({});
  const context = [
    `已摄入约 ${Math.round(totals.kcal)} kcal，蛋白质 ${num(round1(totals.protein))}g，脂肪 ${num(round1(totals.fat))}g，碳水 ${num(round1(totals.carbs))}g`,
    target.kcal != null ? `热量预算 ${num(target.kcal)}，剩余 ${Math.round(target.kcal - totals.kcal)}` : "未设热量预算",
    target.proteinMin != null ? `蛋白质下限 ${num(target.proteinMin)}g，还差 ${num(round1(Math.max(0, target.proteinMin - totals.protein)))}g` : "",
    target.fatMax != null ? `脂肪上限 ${num(target.fatMax)}g，距上限 ${num(round1(target.fatMax - totals.fat))}g` : "",
    target.carbsMax != null ? `碳水上限 ${num(target.carbsMax)}g，距上限 ${num(round1(target.carbsMax - totals.carbs))}g` : "",
    favorites.length ? `常吃：${favorites.map((f) => f.name).join("、")}` : "",
  ].filter(Boolean).join("；");
  const estimate = useMutation({
    mutationFn: (exclude: string[]) => api.estimateTrial({
      mealType, description: description.trim(), exclude, context,
    }),
    onSuccess: (r) => {
      setCandidates(r.candidates);
      setScales({}); setShowScale({}); keys.current = {};
      setError("");
    },
    onError: () => setError("试算没能完成，可以手动填一个方案试算，或回对话里让我试算。"),
  });
  const confirm = useMutation({
    mutationFn: async ({ c, i }: { c: Candidate; i: number }) => {
      const scale = scales[i] ?? 1;
      keys.current[i] ??= newKey();
      return api.addMeal({
        date, mealType, timeLabel: nowTime(),
        items: scale === 1 ? c.items : `${c.items}\n（份量 ×${scale}）`,
        kcal: Math.round(c.kcal * scale), protein: round1(c.protein * scale),
        fat: round1(c.fat * scale), carbs: round1(c.carbs * scale),
        note: `试算确认：${c.name}。${c.portionBasis}`,
        clientKey: keys.current[i],
        estimateLow: Math.round(c.kcalLow * scale),
        estimateHigh: Math.round(c.kcalHigh * scale),
        uncertainty: c.note, pendingEstimate: false, correctionNote: "",
      });
    },
    onSuccess: (r) => onConfirmed(r.duplicated ? "这一餐已经记过了，没有重复记" : `已记下${mealType}`),
    onError: () => setError("记录失败，稍后再试（重试不会重复记）"),
  });
  const projected = (c: Candidate, scale: number) => ({
    kcal: Math.round(totals.kcal + c.kcal * scale),
    protein: round1(totals.protein + c.protein * scale),
    fat: round1(totals.fat + c.fat * scale),
    carbs: round1(totals.carbs + c.carbs * scale),
  });
  const inputCls = "w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 text-base tabular-nums";
  return (
    <Sheet label={`试算${mealType}`} onClose={onClose}>
      <p className="text-sm leading-6 text-[var(--dim)]">
        试算不记账：退出不改变今日总量，点「已吃，确认记录」才记一餐。
        当前：已摄入约 {Math.round(totals.kcal)} kcal
        {target.kcal != null ? `，剩余预算 ${Math.round(target.kcal - totals.kcal)} kcal` : ""}
        {target.proteinMin != null ? `，蛋白质还差 ${num(round1(Math.max(0, target.proteinMin - totals.protein)))}g` : ""}
        {target.fatMax != null ? `，脂肪距上限 ${num(round1(target.fatMax - totals.fat))}g` : ""}。
      </p>
      <label className="mt-4 block text-sm text-[var(--dim)]" htmlFor="trial-desc">
        想吃什么（留空则按剩余预算推荐少油搭配）
      </label>
      <div className="mt-1 flex gap-2">
        <input {...FIELDS.estimateTrial.description} id="trial-desc" value={description}
          placeholder="如 牛肉面一碗" className={inputCls}
          onChange={(e) => setDescription(e.target.value)} />
        <button type="button" disabled={estimate.isPending}
          className="min-h-12 shrink-0 rounded-full bg-[var(--hero)] px-5 font-semibold text-[var(--hero-text)] disabled:opacity-50"
          onClick={() => estimate.mutate([])}>
          {estimate.isPending ? "试算中…" : "试算"}
        </button>
      </div>
      {error && <p role="alert" className="mt-2 text-sm" style={{ color: "var(--fat)" }}>{error}</p>}

      <div className="mt-4 space-y-3">
        {candidates.map((c, i) => {
          const scale = scales[i] ?? 1;
          const p = projected(c, scale);
          return (
            <article key={`${c.name}-${i}`} className="rounded-[18px] border border-[var(--border)] px-4 py-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="font-semibold">{c.name}</h3>
                <span className="tabular-nums">
                  <span className="font-display text-2xl font-bold">{Math.round(c.kcal * scale)}</span>
                  <span className="ml-1 text-xs text-[var(--dim)]">
                    kcal（估算 {Math.round(c.kcalLow * scale)}–{Math.round(c.kcalHigh * scale)}）
                  </span>
                </span>
              </div>
              <p className="mt-1 whitespace-pre-line text-sm leading-6">{c.items}</p>
              <p className="mt-1 text-xs text-[var(--dim)]">份量依据：{c.portionBasis}{c.note ? ` · ${c.note}` : ""}</p>
              <p className="mt-2 rounded-[12px] bg-[var(--bg)] px-3 py-2 text-sm tabular-nums">
                吃完预计全天共 {p.kcal} kcal
                {target.kcal != null
                  ? p.kcal > target.kcal
                    ? `，超预算 ${p.kcal - target.kcal}`
                    : `，预算内还剩 ${target.kcal - p.kcal}`
                  : ""}
                {" · "}蛋白质 {num(p.protein)}g · 碳水 {num(p.carbs)}g · 脂肪 {num(p.fat)}g
                {target.fatMax != null && p.fat > target.fatMax
                  ? `（脂肪超上限 ${num(round1(p.fat - target.fatMax))}g）` : ""}
              </p>
              {showScale[i] && (
                <div className="mt-3 flex items-center gap-3">
                  <label className="text-sm" htmlFor={`trial-scale-${i}`}>份量 ×{num(scale)}</label>
                  <input id={`trial-scale-${i}`} type="range" min={0.5} max={1.5} step={0.1}
                    value={scale} className="flex-1"
                    onChange={(e) => setScales({ ...scales, [i]: Number(e.target.value) })} />
                </div>
              )}
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" disabled={confirm.isPending}
                  className="min-h-11 rounded-full bg-[var(--hero)] px-5 font-semibold text-[var(--hero-text)] disabled:opacity-50"
                  onClick={() => confirm.mutate({ c, i })}>
                  已吃，确认记录
                </button>
                <button type="button" className="min-h-11 rounded-full border border-[var(--border)] px-4"
                  aria-expanded={Boolean(showScale[i])}
                  onClick={() => setShowScale({ ...showScale, [i]: !showScale[i] })}>
                  调整份量
                </button>
              </div>
            </article>
          );
        })}
      </div>
      {candidates.length > 0 && (
        <button type="button" disabled={estimate.isPending}
          className="mt-3 min-h-11 rounded-full border border-[var(--border)] px-5 disabled:opacity-50"
          onClick={() => estimate.mutate(candidates.map((c) => c.name))}>
          换一种搭配
        </button>
      )}

      <details className="mt-5">
        <summary className="cursor-pointer text-sm text-[var(--dim)] underline">
          手动填一个方案试算（或回对话发照片让我估）
        </summary>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <div className="col-span-2">
            <label className="text-sm text-[var(--dim)]" htmlFor="manual-name">方案名</label>
            <input id="manual-name" value={manual.name} className={`${inputCls} mt-1`}
              placeholder="如 半份面加青菜"
              onChange={(e) => setManual({ ...manual, name: e.target.value })} />
          </div>
          {([["kcal", "热量 kcal"], ["protein", "蛋白质 g"], ["fat", "脂肪 g"], ["carbs", "碳水 g"]] as const)
            .map(([key, label]) => (
              <div key={key}>
                <label className="text-sm text-[var(--dim)]" htmlFor={`manual-${key}`}>{label}</label>
                <input id={`manual-${key}`} type="number" inputMode="decimal" value={manual[key]}
                  className={`${inputCls} mt-1`}
                  onChange={(e) => setManual({ ...manual, [key]: e.target.value })} />
              </div>
            ))}
        </div>
        <button type="button" className="mt-3 min-h-11 rounded-full border border-[var(--border)] px-5"
          onClick={() => {
            const kcal = Number(manual.kcal) || 0;
            if (!manual.name.trim() || kcal <= 0) { setError("手动方案至少填名称和热量"); return; }
            setError("");
            setCandidates([{
              name: manual.name.trim(), items: manual.name.trim(),
              kcal, protein: Number(manual.protein) || 0,
              fat: Number(manual.fat) || 0, carbs: Number(manual.carbs) || 0,
              kcalLow: Math.round(kcal * 0.85), kcalHigh: Math.round(kcal * 1.15),
              portionBasis: "手动填写", note: "区间按 ±15% 估",
            }, ...candidates]);
            keys.current = {};
          }}>
          加入试算
        </button>
        <p className="mt-2 text-xs leading-5 text-[var(--dim)]">
          照片估算：在「记一餐」里附餐前/餐后照片，或直接回 Muse 对话发照片，我估好会写进同一条记录。
        </p>
      </details>
    </Sheet>
  );
}

function CopyMealSheet({
  source, targetDate, onClose, onDone,
}: {
  source: Meal; targetDate: string; onClose: () => void; onDone: (msg: string) => void;
}) {
  const [items, setItems] = useState(source.items);
  const [kcal, setKcal] = useState(String(source.kcal));
  const [protein, setProtein] = useState(String(source.protein));
  const [fat, setFat] = useState(String(source.fat));
  const [carbs, setCarbs] = useState(String(source.carbs));
  const [error, setError] = useState("");
  const key = useRef(newKey());
  const diff = (v: string, orig: number) => round1((Number(v) || 0) - orig);
  const save = useMutation({
    mutationFn: () => api.copyMeal({
      sourceId: source.id, date: targetDate, clientKey: key.current,
      timeLabel: targetDate === localDate() ? nowTime() : source.timeLabel,
      items: items.trim(), kcal: Number(kcal) || 0, protein: Number(protein) || 0,
      fat: Number(fat) || 0, carbs: Number(carbs) || 0,
      note: `复制自${fmtDateLabel(source.date)}${source.mealType}`,
    }),
    onSuccess: (r) => onDone(r.duplicated ? "已经复制过了，没有重复记" : `已复制到${fmtDateLabel(targetDate)}`),
    onError: () => setError("复制失败，稍后再试（重试不会重复记）"),
  });
  const inputCls = "w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 text-base tabular-nums";
  const fields: Array<[string, string, (v: string) => void, number]> = [
    ["热量 kcal", kcal, setKcal, source.kcal], ["蛋白质 g", protein, setProtein, source.protein],
    ["脂肪 g", fat, setFat, source.fat], ["碳水 g", carbs, setCarbs, source.carbs],
  ];
  return (
    <Sheet label={`复制${source.mealType}到${fmtDateLabel(targetDate)}`} onClose={onClose}>
      <p className="text-sm leading-6 text-[var(--dim)]">
        来源：{fmtDateLabel(source.date)} {source.timeLabel} {source.mealType}，{Math.round(source.kcal)} kcal。
        改份量只影响新记录，来源那餐不变。比如牛奶改成 470ml、少一个蛋黄，直接改下面明细和数值。
      </p>
      <label className="mt-4 block text-sm text-[var(--dim)]" htmlFor="copy-items">食物明细</label>
      <textarea {...FIELDS.copyMeal.items} id="copy-items" rows={4} value={items}
        className={`${inputCls} mt-1`} onChange={(e) => setItems(e.target.value)} />
      <div className="mt-4 grid grid-cols-2 gap-3">
        {fields.map(([label, value, set, orig]) => (
          <div key={label}>
            <label className="text-sm text-[var(--dim)]" htmlFor={`copy-${label}`}>{label}</label>
            <input id={`copy-${label}`} type="number" inputMode="decimal" value={value}
              className={`${inputCls} mt-1`} onChange={(e) => set(e.target.value)} />
            <div className="mt-1 text-xs text-[var(--dim)] tabular-nums">
              原 {num(orig)} · 差值 {diff(value, orig) > 0 ? "+" : ""}{num(diff(value, orig))}
            </div>
          </div>
        ))}
      </div>
      {error && <p role="alert" className="mt-2 text-sm" style={{ color: "var(--fat)" }}>{error}</p>}
      <button type="button" disabled={save.isPending}
        className="mt-5 min-h-12 w-full rounded-full bg-[var(--hero)] font-semibold text-[var(--hero-text)] disabled:opacity-50"
        onClick={() => save.mutate()}>
        {save.isPending ? "保存中…" : "确认复制"}
      </button>
    </Sheet>
  );
}

function MealForm({
  date, today, state, favorites, onClose, onQueue, onSaved,
}: {
  date: string; today: string;
  state: { mode: "add" | "edit" | "correct"; meal: Meal | null; presetType?: MealType };
  favorites: Favorite[];
  onClose: () => void;
  onQueue: (q: QueuedMeal) => void;
  onSaved: (msg: string, undo?: () => void) => void;
}) {
  const meal = state.meal;
  const isToday = date === today;
  const [mealType, setMealType] = useState<MealType>(
    meal?.mealType ?? state.presetType ?? defaultMealType(isToday));
  const [timeLabel, setTimeLabel] = useState(meal?.timeLabel ?? (isToday ? nowTime() : ""));
  const [items, setItems] = useState(meal?.items ?? "");
  const [kcal, setKcal] = useState(meal ? String(meal.kcal) : "");
  const [protein, setProtein] = useState(meal ? String(meal.protein) : "");
  const [fat, setFat] = useState(meal ? String(meal.fat) : "");
  const [carbs, setCarbs] = useState(meal ? String(meal.carbs) : "");
  const [leftover, setLeftover] = useState("");
  const [error, setError] = useState("");
  const [photo, setPhoto] = useState<{ file: File; url: string; kind: "餐前" | "餐后" } | null>(null);
  const [followUp, setFollowUp] = useState("");
  const [answer, setAnswer] = useState("");
  const [estimateNote, setEstimateNote] = useState("");
  const [estimating, setEstimating] = useState(false);
  const clientKey = useRef(newKey());
  const estimateRange = useRef<{ low: number | null; high: number | null; uncertainty: string }>({
    low: meal?.estimateLow ?? null, high: meal?.estimateHigh ?? null,
    uncertainty: meal?.uncertainty ?? "",
  });

  const uploadPhoto = async (mealId: number) => {
    if (!photo) return;
    try {
      const { dataBase64, mimeType } = await fileToBase64(photo.file);
      await api.uploadMealPhoto({ mealId, kind: photo.kind, dataBase64, mimeType });
    } catch { /* photo is best-effort; meal already saved */ }
  };

  const save = useMutation({
    mutationFn: async () => {
      const payload = {
        mealType, timeLabel: timeLabel.trim(), items: items.trim(),
        kcal: Number(kcal) || 0, protein: Number(protein) || 0,
        fat: Number(fat) || 0, carbs: Number(carbs) || 0,
        note: meal?.note ?? "",
        estimateLow: estimateRange.current.low,
        estimateHigh: estimateRange.current.high,
        uncertainty: estimateRange.current.uncertainty,
        pendingEstimate: meal?.pendingEstimate ?? false,
        correctionNote: state.mode === "correct"
          ? [meal?.correctionNote, leftover.trim()].filter(Boolean).join("；")
          : meal?.correctionNote ?? "",
      };
      if (state.mode === "edit" && meal) {
        await api.updateMeal({ id: meal.id, ...payload });
        await uploadPhoto(meal.id);
        return { msg: "已更新这一餐" };
      }
      if (state.mode === "correct" && meal) {
        const r = await api.correctMeal({ id: meal.id, ...payload });
        await uploadPhoto(meal.id);
        const prev = r.previous;
        return {
          msg: `已修正${meal.mealType}，汇总已刷新`,
          undo: prev ? () => {
            void api.correctMeal({
              id: meal.id, mealType: prev.mealType, timeLabel: prev.timeLabel,
              items: prev.items, kcal: prev.kcal, protein: prev.protein,
              fat: prev.fat, carbs: prev.carbs, note: prev.note,
              estimateLow: prev.estimateLow, estimateHigh: prev.estimateHigh,
              uncertainty: prev.uncertainty, pendingEstimate: prev.pendingEstimate,
              correctionNote: prev.correctionNote,
            });
          } : undefined,
        };
      }
      const r = await api.addMeal({ date, ...payload, clientKey: clientKey.current });
      await uploadPhoto(r.id);
      return { msg: r.duplicated ? "这一餐已经记过了，没有重复记" : "已记下这一餐" };
    },
    onSuccess: (r) => onSaved(r.msg, r.undo),
    onError: () => {
      if (state.mode === "add") {
        onQueue({
          clientKey: clientKey.current, date, mealType,
          timeLabel: timeLabel.trim(), items: items.trim(),
          kcal: Number(kcal) || 0, protein: Number(protein) || 0,
          fat: Number(fat) || 0, carbs: Number(carbs) || 0, note: "",
        });
        onSaved("没连上，已存到本机待同步，恢复后自动保存");
      } else {
        setError("保存失败，检查一下数字再试");
      }
    },
  });

  const runEstimate = async (withAnswer: boolean) => {
    if (!photo) return;
    setEstimating(true);
    setError("");
    try {
      const { dataBase64, mimeType } = await fileToBase64(photo.file);
      if (mimeType !== "image/jpeg" && mimeType !== "image/png") {
        setError("照片估算只支持 JPG/PNG；可以回 Muse 对话发这张照片，我估好写进同一条记录。");
        return;
      }
      const r = await api.estimatePhoto({
        dataBase64, mimeType, mealType, answer: withAnswer ? answer.trim() : "",
      });
      setItems(r.items);
      setKcal(String(Math.round(r.kcal)));
      setProtein(String(round1(r.protein)));
      setFat(String(round1(r.fat)));
      setCarbs(String(round1(r.carbs)));
      estimateRange.current = {
        low: Math.round(r.kcalLow), high: Math.round(r.kcalHigh), uncertainty: r.uncertainty,
      };
      setEstimateNote(`估算区间 ${Math.round(r.kcalLow)}–${Math.round(r.kcalHigh)} kcal · ${r.uncertainty}`);
      setFollowUp(withAnswer ? "" : r.followUp);
    } catch {
      setError("照片估算没能完成，可以手填营养，或回 Muse 对话发照片让我估。");
    } finally { setEstimating(false); }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!items.trim() && !kcal) { setError("至少写一下吃了什么，或填热量"); return; }
    if (state.mode === "correct" && !leftover.trim()) {
      setError("写一下修正内容，如「米饭剩了40g」"); return;
    }
    setError("");
    save.mutate();
  };
  const inputCls = "w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 text-base tabular-nums";
  const title = state.mode === "edit" && meal ? `编辑${meal.mealType}`
    : state.mode === "correct" && meal ? `修正${meal.mealType}（剩量）`
    : `记一餐 · ${isToday ? "今天" : fmtDateLabel(date)}`;
  return (
    <Sheet label={title} onClose={onClose}>
      <form onSubmit={submit}>
        {state.mode === "correct" && meal?.correctionNote && (
          <p className="mb-3 rounded-[12px] bg-[var(--bg)] px-3 py-2 text-sm leading-6">
            这餐已修正过：{meal.correctionNote}。确认这次不是重复扣减，再保存。
          </p>
        )}
        <div className="flex flex-wrap gap-2" role="group" aria-label="餐次">
          {MEAL_TYPES.map((t) => (
            <button key={t} type="button" aria-pressed={mealType === t}
              className={`rounded-full px-4 py-2 text-sm ${mealType === t
                ? "bg-[var(--hero)] font-semibold text-[var(--hero-text)]"
                : "border border-[var(--border)]"}`}
              onClick={() => setMealType(t)}>{t}</button>
          ))}
        </div>
        <div className="mt-4 grid grid-cols-[1fr_auto] items-end gap-3">
          <div>
            <label className="text-sm text-[var(--dim)]" htmlFor="meal-items">
              吃了什么（每行一种，带份量更好估）
            </label>
            <textarea {...FIELDS.addMeal.items} id="meal-items" rows={4} value={items}
              placeholder={"米饭 150g\n鸡腿 1 个\n青菜 一份"}
              className={`${inputCls} mt-1`} onChange={(e) => setItems(e.target.value)} />
          </div>
          <div className="w-24">
            <label className="text-sm text-[var(--dim)]" htmlFor="meal-time">时间</label>
            <input {...FIELDS.addMeal.timeLabel} id="meal-time" value={timeLabel} placeholder="12:30"
              className={`${inputCls} mt-1`} onChange={(e) => setTimeLabel(e.target.value)} />
          </div>
        </div>

        {state.mode === "add" && favorites.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="常吃食物快捷填入">
            {favorites.slice(0, 6).map((f) => (
              <button key={f.id} type="button"
                className="rounded-full border border-[var(--border)] px-3.5 py-2 text-sm"
                onClick={() => {
                  setItems(items ? `${items}\n${f.items || f.name}` : (f.items || f.name));
                  if (f.kcal != null) setKcal(String((Number(kcal) || 0) + f.kcal));
                  if (f.protein != null) setProtein(String(round1((Number(protein) || 0) + f.protein)));
                  if (f.fat != null) setFat(String(round1((Number(fat) || 0) + f.fat)));
                  if (f.carbs != null) setCarbs(String(round1((Number(carbs) || 0) + f.carbs)));
                }}>
                ＋{f.name}
              </button>
            ))}
          </div>
        )}

        {state.mode === "correct" && (
          <div className="mt-4">
            <label className="text-sm text-[var(--dim)]" htmlFor="meal-leftover">
              修正内容（区分原盛量和实吃量）
            </label>
            <input id="meal-leftover" value={leftover}
              placeholder="如 米饭剩了40g，已按实吃量改"
              className={`${inputCls} mt-1`} onChange={(e) => setLeftover(e.target.value)} />
            <p className="mt-1 text-xs text-[var(--dim)]">
              下面数值改成实吃量后保存；首页、明细和趋势会一起刷新，也可撤销。
            </p>
          </div>
        )}

        <div className="mt-4 rounded-[14px] border border-[var(--border)] px-3 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium">照片</span>
            {(["餐前", "餐后"] as const).map((k) => (
              <label key={k} className="cursor-pointer rounded-full border border-[var(--border)] px-4 py-2 text-sm">
                {k}照
                <input type="file" accept="image/*" className="sr-only"
                  aria-label={`上传${k}照片`}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) setPhoto({ file, url: URL.createObjectURL(file), kind: k });
                  }} />
              </label>
            ))}
            {photo && (
              <button type="button" disabled={estimating}
                className="rounded-full bg-[var(--hero)] px-4 py-2 text-sm font-semibold text-[var(--hero-text)] disabled:opacity-50"
                onClick={() => void runEstimate(false)}>
                {estimating ? "估算中…" : "让 Muse 估算"}
              </button>
            )}
          </div>
          {photo && (
            <div className="mt-2 flex items-center gap-3">
              <img src={photo.url} alt={`${photo.kind}照片预览`} className="h-20 w-20 rounded-[12px] object-cover" />
              <span className="text-xs text-[var(--dim)]">
                {photo.kind}照，保存时会挂到这一餐上。传不了图时回 Muse 对话发照片也行。
              </span>
            </div>
          )}
          {estimateNote && <p className="mt-2 text-xs text-[var(--dim)]">{estimateNote}</p>}
          {followUp && (
            <div className="mt-3">
              <label className="text-sm" htmlFor="meal-followup">只问一项：{followUp}</label>
              <div className="mt-1 flex gap-2">
                <input {...FIELDS.estimatePhoto.answer} id="meal-followup" value={answer}
                  className={inputCls} onChange={(e) => setAnswer(e.target.value)} />
                <button type="button" disabled={estimating || !answer.trim()}
                  className="min-h-11 shrink-0 rounded-full border border-[var(--border)] px-4 disabled:opacity-50"
                  onClick={() => void runEstimate(true)}>
                  按这个修正
                </button>
              </div>
            </div>
          )}
        </div>

        <details className="mt-4" open={state.mode !== "add" || Boolean(kcal)}>
          <summary className="cursor-pointer text-sm text-[var(--dim)] underline">
            营养数值（手填，可折叠）
          </summary>
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <label className="text-sm" style={{ color: "var(--fat)" }} htmlFor="meal-kcal">热量 kcal</label>
              <input {...FIELDS.addMeal.kcal} id="meal-kcal" type="number" inputMode="decimal"
                value={kcal} placeholder="0" className={`${inputCls} mt-1`}
                onChange={(e) => setKcal(e.target.value)} />
            </div>
            <div>
              <label className="text-sm" style={{ color: "var(--protein)" }} htmlFor="meal-protein">蛋白质 g</label>
              <input {...FIELDS.addMeal.protein} id="meal-protein" type="number" inputMode="decimal"
                value={protein} placeholder="0" className={`${inputCls} mt-1`}
                onChange={(e) => setProtein(e.target.value)} />
            </div>
            <div>
              <label className="text-sm" style={{ color: "var(--fat)" }} htmlFor="meal-fat">脂肪 g</label>
              <input {...FIELDS.addMeal.fat} id="meal-fat" type="number" inputMode="decimal"
                value={fat} placeholder="0" className={`${inputCls} mt-1`}
                onChange={(e) => setFat(e.target.value)} />
            </div>
            <div>
              <label className="text-sm" style={{ color: "var(--carbs)" }} htmlFor="meal-carbs">碳水 g</label>
              <input {...FIELDS.addMeal.carbs} id="meal-carbs" type="number" inputMode="decimal"
                value={carbs} placeholder="0" className={`${inputCls} mt-1`}
                onChange={(e) => setCarbs(e.target.value)} />
            </div>
          </div>
          <p className="mt-2 text-xs text-[var(--dim)]">
            不确定就填个大概；也可以把照片发给我，我估好同步进同一条记录。
          </p>
        </details>
        {error && <p role="alert" className="mt-2 text-sm" style={{ color: "var(--fat)" }}>{error}</p>}
        <button type="submit" disabled={save.isPending}
          className="mt-5 min-h-12 w-full rounded-full bg-[var(--hero)] font-semibold text-[var(--hero-text)] disabled:opacity-50">
          {save.isPending ? "保存中…" : "保存"}
        </button>
      </form>
    </Sheet>
  );
}

function BodyForm({
  date, today, record, onClose, onSaved,
}: {
  date: string; today: string; record: BodyRecord | null;
  onClose: () => void; onSaved: () => void;
}) {
  const [formDate, setFormDate] = useState(record?.date ?? date);
  const [weight, setWeight] = useState(record?.weightKg != null ? String(record.weightKg) : "");
  const [bodyFat, setBodyFat] = useState(record?.bodyFatPct != null ? String(record.bodyFatPct) : "");
  const [waist, setWaist] = useState(record?.waistCm != null ? String(record.waistCm) : "");
  const [chest, setChest] = useState(record?.chestCm != null ? String(record.chestCm) : "");
  const [hip, setHip] = useState(record?.hipCm != null ? String(record.hipCm) : "");
  const [note, setNote] = useState(record?.note ?? "");
  const [error, setError] = useState("");
  const parse = (v: string) => {
    const n = Number(v);
    return v.trim() !== "" && Number.isFinite(n) && n > 0 ? n : undefined;
  };
  const save = useMutation({
    mutationFn: async () => {
      const payload = {
        date: formDate, weightKg: parse(weight), bodyFatPct: parse(bodyFat),
        waistCm: parse(waist), chestCm: parse(chest), hipCm: parse(hip),
        note: note.trim() || undefined,
      };
      return record
        ? await api.updateBodyRecord({ id: record.id, ...payload })
        : await api.addBodyRecord(payload);
    },
    onSuccess: onSaved,
    onError: (e) => setError(e instanceof Error ? e.message : "保存失败，检查一下数字再试"),
  });
  const inputCls = "w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 text-base tabular-nums";
  const extraFields: Array<{
    id: string; label: string; value: string; set: (v: string) => void;
    spread: Record<string, unknown>;
  }> = [
    { id: "body-fat", label: "体脂率 %", value: bodyFat, set: setBodyFat, spread: FIELDS.addBodyRecord.bodyFatPct },
    { id: "body-waist", label: "腰围 cm", value: waist, set: setWaist, spread: FIELDS.addBodyRecord.waistCm },
    { id: "body-chest", label: "胸围 cm", value: chest, set: setChest, spread: FIELDS.addBodyRecord.chestCm },
    { id: "body-hip", label: "臀围 cm", value: hip, set: setHip, spread: FIELDS.addBodyRecord.hipCm },
  ];
  const tags = ["晨起空腹", "运动后", "睡前", "餐后"];
  return (
    <Sheet label={record ? "编辑身体记录" : "记体重"} onClose={onClose}>
      <form onSubmit={(e) => {
        e.preventDefault();
        if (!formDate) { setError("选一下日期"); return; }
        if (![weight, bodyFat, waist, chest, hip].some((v) => parse(v) != null)) {
          setError("至少填一项：体重、体脂率或围度"); return;
        }
        setError(""); save.mutate();
      }}>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-sm text-[var(--dim)]" htmlFor="body-date">日期</label>
            <input {...FIELDS.addBodyRecord.date} id="body-date" type="date" max={today}
              value={formDate} className={`${inputCls} mt-1`}
              onChange={(e) => setFormDate(e.target.value)} />
          </div>
          <div>
            <label className="text-sm text-[var(--dim)]" htmlFor="body-weight">体重 kg</label>
            <input {...FIELDS.addBodyRecord.weightKg} id="body-weight" type="number"
              inputMode="decimal" step="0.1" value={weight} placeholder="如 72.5"
              className={`${inputCls} mt-1`} onChange={(e) => setWeight(e.target.value)} />
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="称重场景标签">
          {tags.map((t) => (
            <button key={t} type="button" aria-pressed={note === t}
              className={`rounded-full px-4 py-2 text-sm ${note === t
                ? "bg-[var(--hero)] font-semibold text-[var(--hero-text)]"
                : "border border-[var(--border)]"}`}
              onClick={() => setNote(note === t ? "" : t)}>{t}</button>
          ))}
        </div>
        <details className="mt-4" open={Boolean(record && (bodyFat || waist || chest || hip))}>
          <summary className="cursor-pointer text-sm text-[var(--dim)] underline">
            围度、体脂与备注（按需展开）
          </summary>
          <div className="mt-3 grid grid-cols-2 gap-3">
            {extraFields.map((f) => (
              <div key={f.id}>
                <label className="text-sm text-[var(--dim)]" htmlFor={f.id}>{f.label}</label>
                <input {...f.spread} id={f.id} type="number" inputMode="decimal" step="0.1"
                  value={f.value} placeholder="选填" className={`${inputCls} mt-1`}
                  onChange={(e) => f.set(e.target.value)} />
              </div>
            ))}
            <div className="col-span-2">
              <label className="text-sm text-[var(--dim)]" htmlFor="body-note">备注</label>
              <input {...FIELDS.addBodyRecord.note} id="body-note" value={note}
                placeholder="如 晨起空腹" className={`${inputCls} mt-1`}
                onChange={(e) => setNote(e.target.value)} />
            </div>
          </div>
        </details>
        {error && <p role="alert" className="mt-2 text-sm" style={{ color: "var(--fat)" }}>{error}</p>}
        <button type="submit" disabled={save.isPending}
          className="mt-5 min-h-12 w-full rounded-full bg-[var(--hero)] font-semibold text-[var(--hero-text)] disabled:opacity-50">
          {save.isPending ? "保存中…" : "保存"}
        </button>
      </form>
    </Sheet>
  );
}

function CalendarSheet({
  date, today, recorded, onClose, onPick,
}: {
  date: string; today: string; recorded: RecordedDay[];
  onClose: () => void; onPick: (d: string) => void;
}) {
  const [month, setMonth] = useState(date.slice(0, 7));
  const byDate = useMemo(() => new Map(recorded.map((r) => [r.date, r])), [recorded]);
  const [year = 2026, mon = 1] = month.split("-").map(Number);
  const first = new Date(year, mon - 1, 1);
  const leadBlanks = (first.getDay() + 6) % 7;
  const daysInMonth = new Date(year, mon, 0).getDate();
  const pad = (n: number) => String(n).padStart(2, "0");
  const shiftMonth = (delta: number) => {
    const d = new Date(year, mon - 1 + delta, 1);
    setMonth(`${d.getFullYear()}-${pad(d.getMonth() + 1)}`);
  };
  const atCurrentMonth = month >= today.slice(0, 7);
  return (
    <Sheet label={`${year}年${mon}月`} onClose={onClose}>
      <div className="flex items-center justify-between">
        <button type="button" aria-label="上个月"
          className="h-11 w-11 rounded-full border border-[var(--border)] text-lg"
          onClick={() => shiftMonth(-1)}>‹</button>
        <span className="text-sm text-[var(--dim)]">数字 = 当天摄入 kcal</span>
        <button type="button" aria-label="下个月" disabled={atCurrentMonth}
          className="h-11 w-11 rounded-full border border-[var(--border)] text-lg disabled:opacity-30"
          onClick={() => shiftMonth(1)}>›</button>
      </div>
      <div className="mt-3 grid grid-cols-7 text-center text-xs text-[var(--dim)]" aria-hidden>
        {["一", "二", "三", "四", "五", "六", "日"].map((w) => (
          <div key={w} className="py-1">周{w}</div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {Array.from({ length: leadBlanks }, (_, i) => <div key={`blank-${i}`} />)}
        {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((day) => {
          const d = `${month}-${pad(day)}`;
          const rec = byDate.get(d);
          const future = d > today;
          const selected = d === date;
          const label = [
            `查看${mon}月${day}日`,
            rec && rec.mealCount > 0 ? `${Math.round(rec.kcal)}千卡，${rec.mealCount}餐` : "无饮食记录",
            rec?.hasBody ? "有体重记录" : "",
            d === today ? "今天" : "",
          ].filter(Boolean).join("，");
          return (
            <button key={d} type="button" disabled={future} aria-label={label}
              aria-pressed={selected}
              className={`flex min-h-12 flex-col items-center justify-center rounded-[14px] py-1 tabular-nums disabled:opacity-25 ${
                selected ? "bg-[var(--hero)] font-semibold text-[var(--hero-text)]"
                : d === today ? "border border-[var(--protein)]" : ""}`}
              onClick={() => onPick(d)}>
              <span className="text-base leading-5">{day}</span>
              {rec && rec.mealCount > 0 ? (
                <span className={`text-xs leading-4 ${selected ? "text-[var(--hero-dim)]" : "text-[var(--fat)]"}`}>
                  {Math.round(rec.kcal)}
                </span>
              ) : rec && (rec.hasHealth || rec.hasBody) ? (
                <span aria-hidden className="text-xs leading-4 text-[var(--protein)]">●</span>
              ) : (
                <span aria-hidden className="text-xs leading-4">&nbsp;</span>
              )}
            </button>
          );
        })}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3 text-xs text-[var(--dim)]">
        <span><span className="text-[var(--protein)]">●</span> 有健康/体重记录</span>
        <button type="button" className="ml-auto rounded-full border border-[var(--border)] px-4 py-2 text-sm text-[var(--text)]"
          onClick={() => onPick(today)}>回到今天</button>
      </div>
    </Sheet>
  );
}
