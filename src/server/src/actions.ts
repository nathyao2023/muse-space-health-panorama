import { defineAction, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { asc, eq, inArray } from "drizzle-orm";
import * as schema from "./schema";

const mealType = z.enum(["早餐", "午餐", "晚餐", "加餐", "补剂", "其他"]);
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "日期格式应为 YYYY-MM-DD");

const mealInput = z.object({
  mealType,
  timeLabel: z.string().trim().max(40).default(""),
  items: z.string().trim().max(2000).default(""),
  kcal: z.number().min(0).max(10000),
  protein: z.number().min(0).max(1000),
  fat: z.number().min(0).max(1000),
  carbs: z.number().min(0).max(2000),
  note: z.string().trim().max(500).default(""),
  clientKey: z.string().trim().max(80).optional(),
  estimateLow: z.number().min(0).max(10000).nullable().optional(),
  estimateHigh: z.number().min(0).max(10000).nullable().optional(),
  uncertainty: z.string().trim().max(300).default(""),
  pendingEstimate: z.boolean().default(false),
  correctionNote: z.string().trim().max(300).default(""),
});

const mealOut = z.object({
  id: z.number(),
  date: z.string(),
  mealType,
  timeLabel: z.string(),
  items: z.string(),
  kcal: z.number(),
  protein: z.number(),
  fat: z.number(),
  carbs: z.number(),
  note: z.string(),
  source: z.enum(["log", "manual"]),
  estimateLow: z.number().nullable(),
  estimateHigh: z.number().nullable(),
  uncertainty: z.string(),
  pendingEstimate: z.boolean(),
  correctionNote: z.string(),
  photos: z.array(z.object({
    id: z.number(), kind: z.enum(["餐前", "餐后", "其他"]), url: z.string(),
  })),
});

const daySummary = z.object({
  date: z.string(),
  kcal: z.number(),
  protein: z.number(),
  fat: z.number(),
  carbs: z.number(),
  mealCount: z.number(),
  mealTypes: z.array(z.string()),
  hasPendingEstimate: z.boolean(),
});

const healthInput = z.object({
  date: dateStr,
  steps: z.number().int().min(0).max(200000),
  exerciseMinutes: z.number().min(0).max(1440),
  activeKcal: z.number().min(0).max(10000),
  basalKcal: z.number().min(0).max(10000),
  restingHr: z.number().min(20).max(220).nullable().default(null),
  hrvMs: z.number().min(0).max(500).nullable().default(null),
  spo2Pct: z.number().min(50).max(100).nullable().default(null),
  weightKg: z.number().min(20).max(300).nullable().default(null),
  bodyFatPct: z.number().min(1).max(70).nullable().default(null),
  sleepMinutes: z.number().min(0).max(1440).nullable().default(null),
  deepMinutes: z.number().min(0).max(1440).nullable().default(null),
  remMinutes: z.number().min(0).max(1440).nullable().default(null),
  coreMinutes: z.number().min(0).max(1440).nullable().default(null),
  awakeMinutes: z.number().min(0).max(1440).nullable().default(null),
  bedtime: z.string().trim().max(10).default(""),
  wakeTime: z.string().trim().max(10).default(""),
  note: z.string().trim().max(200).default(""),
});

const healthOut = healthInput.extend({
  totalKcal: z.number(), // active + basal expenditure
});

const bodyInput = z.object({
  date: dateStr,
  weightKg: z.number().min(20).max(300).optional(),
  bodyFatPct: z.number().min(1).max(70).optional(),
  waistCm: z.number().min(30).max(250).optional(),
  chestCm: z.number().min(30).max(250).optional(),
  hipCm: z.number().min(30).max(250).optional(),
  note: z.string().trim().max(200).optional(),
});

const bodyOut = z.object({
  id: z.number(),
  date: z.string(),
  weightKg: z.number().nullable(),
  bodyFatPct: z.number().nullable(),
  waistCm: z.number().nullable(),
  chestCm: z.number().nullable(),
  hipCm: z.number().nullable(),
  note: z.string(),
});

const recordedDay = z.object({
  date: z.string(),
  kcal: z.number(),
  mealCount: z.number(),
  hasHealth: z.boolean(),
  hasBody: z.boolean(),
});

const targetFields = {
  kcal: z.number().min(0).max(10000).nullable().default(null),
  proteinMin: z.number().min(0).max(1000).nullable().default(null),
  fatMax: z.number().min(0).max(1000).nullable().default(null),
  carbsMax: z.number().min(0).max(2000).nullable().default(null),
};
const targetOut = z.object({
  kcal: z.number().nullable(), proteinMin: z.number().nullable(),
  fatMax: z.number().nullable(), carbsMax: z.number().nullable(),
  source: z.enum(["manual", "template", "none"]),
  templateId: z.number().nullable(), templateName: z.string(),
  note: z.string(),
});
const templateOut = z.object({
  id: z.number(), name: z.string(),
  kcal: z.number().nullable(), proteinMin: z.number().nullable(),
  fatMax: z.number().nullable(), carbsMax: z.number().nullable(),
});
const favoriteInput = z.object({
  name: z.string().trim().min(1).max(60),
  items: z.string().trim().max(1000).default(""),
  kcal: z.number().min(0).max(10000).nullable().default(null),
  protein: z.number().min(0).max(1000).nullable().default(null),
  fat: z.number().min(0).max(1000).nullable().default(null),
  carbs: z.number().min(0).max(2000).nullable().default(null),
  note: z.string().trim().max(300).default(""),
});
const favoriteOut = favoriteInput.extend({ id: z.number() });
const dailyLogInput = z.object({
  date: dateStr,
  waterMl: z.number().min(0).max(20000).nullable().default(null),
  fiberG: z.number().min(0).max(500).nullable().default(null),
  bowelCount: z.number().int().min(0).max(30).nullable().default(null),
  bowelTime: z.string().trim().max(10).default(""),
  bowelBleeding: z.boolean().nullable().default(null),
  note: z.string().trim().max(200).default(""),
});
const dailyLogOut = dailyLogInput;

type MealRow = typeof schema.meals.$inferSelect;
type HealthRow = typeof schema.healthDays.$inferSelect;
type BodyRow = typeof schema.bodyRecords.$inferSelect;

function toBodyOut(r: BodyRow): z.infer<typeof bodyOut> {
  return {
    id: r.id, date: r.date, weightKg: r.weightKg, bodyFatPct: r.bodyFatPct,
    waistCm: r.waistCm, chestCm: r.chestCm, hipCm: r.hipCm, note: r.note,
  };
}

function toHealthOut(r: HealthRow): z.infer<typeof healthOut> {
  return {
    date: r.date,
    steps: r.steps,
    exerciseMinutes: r.exerciseMinutes,
    activeKcal: r.activeKcal,
    basalKcal: r.basalKcal,
    restingHr: r.restingHr,
    hrvMs: r.hrvMs,
    spo2Pct: r.spo2Pct,
    weightKg: r.weightKg,
    bodyFatPct: r.bodyFatPct,
    sleepMinutes: r.sleepMinutes,
    deepMinutes: r.deepMinutes,
    remMinutes: r.remMinutes,
    coreMinutes: r.coreMinutes,
    awakeMinutes: r.awakeMinutes,
    bedtime: r.bedtime,
    wakeTime: r.wakeTime,
    note: r.note,
    totalKcal: r.activeKcal + r.basalKcal,
  };
}

async function saveDietDay(
  ctx: Ctx,
  date: string,
  meals: Array<z.infer<typeof mealInput>>,
): Promise<number> {
  const db = ctx.db<typeof schema>();
  // Cross-source rule (V2.0): a meal already in the DB keeps Muse's original
  // estimate; sync only fills gaps. Same mealType+timeLabel = same meal, so
  // an incoming duplicate never overwrites stored values — only genuinely
  // missing meals are added. Manual rows are untouched as before.
  const existing = await db.select().from(schema.meals)
    .where(eq(schema.meals.date, date));
  const known = new Set(existing.map((r) => `${r.mealType}|${r.timeLabel}`));
  let added = 0;
  let order = existing.length;
  for (const m of meals) {
    if (known.has(`${m.mealType}|${m.timeLabel}`)) continue;
    await db.insert(schema.meals).values({
      date, mealType: m.mealType, timeLabel: m.timeLabel, items: m.items,
      kcal: m.kcal, protein: m.protein, fat: m.fat, carbs: m.carbs, note: m.note,
      source: "log", sortOrder: order++,
    });
    known.add(`${m.mealType}|${m.timeLabel}`);
    added++;
  }
  return added;
}

function todayShanghai(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date());
}

async function saveHealth(
  ctx: Ctx,
  days: Array<z.infer<typeof healthInput>>,
): Promise<number> {
  const db = ctx.db<typeof schema>();
  // Intraday Apple Health data reaches Muse in chunks from the iPhone, so a
  // sync can read a snapshot that lags the phone (: dashboard showed
  // 314 active kcal while the phone already had 560+). Two guards keep a
  // lagging read from making the dashboard go backwards:
  // - today's cumulative counters (steps / exercise / active / basal) only
  //   ever move up within the day;
  // - a null in the incoming row never wipes a value already stored.
  const existing = days.length
    ? await db.select().from(schema.healthDays)
        .where(inArray(schema.healthDays.date, days.map((d) => d.date)))
    : [];
  const byDate = new Map(existing.map((r) => [r.date, r]));
  const today = todayShanghai();
  for (const d of days) {
    const prev = byDate.get(d.date);
    const cumulative = prev && d.date >= today
      ? {
          steps: Math.max(d.steps, prev.steps),
          exerciseMinutes: Math.max(d.exerciseMinutes, prev.exerciseMinutes),
          activeKcal: Math.max(d.activeKcal, prev.activeKcal),
          basalKcal: Math.max(d.basalKcal, prev.basalKcal),
        }
      : {
          steps: d.steps, exerciseMinutes: d.exerciseMinutes,
          activeKcal: d.activeKcal, basalKcal: d.basalKcal,
        };
    const keep = <T,>(next: T | null, old: T | null | undefined): T | null =>
      next ?? old ?? null;
    const values = {
      date: d.date, ...cumulative,
      restingHr: keep(d.restingHr, prev?.restingHr),
      hrvMs: keep(d.hrvMs, prev?.hrvMs),
      spo2Pct: keep(d.spo2Pct, prev?.spo2Pct),
      weightKg: keep(d.weightKg, prev?.weightKg),
      bodyFatPct: keep(d.bodyFatPct, prev?.bodyFatPct),
      sleepMinutes: keep(d.sleepMinutes, prev?.sleepMinutes),
      deepMinutes: keep(d.deepMinutes, prev?.deepMinutes),
      remMinutes: keep(d.remMinutes, prev?.remMinutes),
      coreMinutes: keep(d.coreMinutes, prev?.coreMinutes),
      awakeMinutes: keep(d.awakeMinutes, prev?.awakeMinutes),
      bedtime: d.bedtime || prev?.bedtime || "",
      wakeTime: d.wakeTime || prev?.wakeTime || "",
      note: d.note,
      updatedAt: new Date(),
    };
    await db
      .insert(schema.healthDays)
      .values(values)
      .onConflictDoUpdate({ target: schema.healthDays.date, set: values });
  }
  return days.length;
}

function toOut(
  r: MealRow,
  photos: Array<{ id: number; kind: "餐前" | "餐后" | "其他"; url: string }> = [],
): z.infer<typeof mealOut> {
  return {
    id: r.id, date: r.date, mealType: r.mealType, timeLabel: r.timeLabel,
    items: r.items, kcal: r.kcal, protein: r.protein, fat: r.fat,
    carbs: r.carbs, note: r.note, source: r.source,
    estimateLow: r.estimateLow, estimateHigh: r.estimateHigh,
    uncertainty: r.uncertainty, pendingEstimate: r.pendingEstimate === 1,
    correctionNote: r.correctionNote, photos,
  };
}

// Chronological meal order for display. Historical imports often have no
// clock time (or a label like 下午), while another meal that day does; the
// old "untimed last" sort put a timed dinner before an untimed lunch, so
// the recent-two view on  showed only supplement + snack and the
// main meals looked lost. Untimed meals fall back to their usual slot.
const MEAL_SLOT_MINUTES: Record<MealRow["mealType"], number> = {
  早餐: 8 * 60, 午餐: 12 * 60, 加餐: 15 * 60 + 30,
  晚餐: 18 * 60 + 30, 补剂: 21 * 60, 其他: 16 * 60,
};
function mealMinutes(r: MealRow): number {
  const m = /(\d{1,2})[:：](\d{2})/.exec(r.timeLabel);
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  if (r.timeLabel.includes("下午")) return 15 * 60 + 30;
  if (r.timeLabel.includes("上午") || r.timeLabel.includes("早上")) return 9 * 60;
  if (r.timeLabel.includes("晚上") || r.timeLabel.includes("夜")) return 20 * 60;
  return MEAL_SLOT_MINUTES[r.mealType];
}
function byMealTime(a: MealRow, b: MealRow): number {
  return mealMinutes(a) - mealMinutes(b)
    || a.sortOrder - b.sortOrder || a.id - b.id;
}

function mealValues(m: z.infer<typeof mealInput>) {
  return {
    mealType: m.mealType, timeLabel: m.timeLabel, items: m.items,
    kcal: m.kcal, protein: m.protein, fat: m.fat, carbs: m.carbs, note: m.note,
    clientKey: m.clientKey ?? null,
    estimateLow: m.estimateLow ?? null, estimateHigh: m.estimateHigh ?? null,
    uncertainty: m.uncertainty, pendingEstimate: m.pendingEstimate ? 1 : 0,
    correctionNote: m.correctionNote,
  };
}

async function setMeta(ctx: Ctx, key: string, value: string) {
  const db = ctx.db<typeof schema>();
  await db
    .insert(schema.meta)
    .values({ key, value })
    .onConflictDoUpdate({ target: schema.meta.key, set: { value } });
}

async function getMeta(ctx: Ctx, key: string): Promise<string | null> {
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.meta).where(eq(schema.meta.key, key));
  return rows[0]?.value ?? null;
}

// A sync counts as pending only while it is fresh; a task that died without
// saving must not block refreshes (or spin the UI) forever. The window is
// generous because a full sync (7 diet days + sleep + 90 health days) can
// legitimately take several minutes — expiring early let a second tap spawn
// a duplicate task while the first was still landing ( dinner).
const SYNC_FRESH_MS = 8 * 60_000;

async function isSyncPending(ctx: Ctx): Promise<boolean> {
  if ((await getMeta(ctx, "sync_pending")) !== "1") return false;
  const startedAt = await getMeta(ctx, "sync_started_at");
  if (!startedAt) return false;
  const started = Date.parse(startedAt);
  return Number.isFinite(started) && Date.now() - started < SYNC_FRESH_MS;
}

// Fictional example meals so a fresh install shows the layout. Replace with your own records.
const SEED: Array<{ date: string } & Pick<z.infer<typeof mealInput>, "mealType" | "timeLabel" | "items" | "kcal" | "protein" | "fat" | "carbs" | "note">> = [
  { date: "2026-01-05", mealType: "早餐", timeLabel: "08:00", items: "燕麦粥 1 碗
水煮蛋 2 个
牛奶 250ml", kcal: 420, protein: 24, fat: 14, carbs: 48, note: "示例数据" },
  { date: "2026-01-05", mealType: "午餐", timeLabel: "12:30", items: "米饭 150g
鸡胸肉 120g
时蔬 150g", kcal: 580, protein: 42, fat: 16, carbs: 62, note: "示例数据" },
  { date: "2026-01-05", mealType: "晚餐", timeLabel: "19:00", items: "清蒸鱼 150g
青菜 200g
红薯 120g", kcal: 460, protein: 36, fat: 14, carbs: 42, note: "示例数据" },
];

export const Actions = {
  getDashboard: defineAction({
    description: "Returns one day's meals and totals plus recent daily summaries for the trend chart.",
    request: z.object({ date: dateStr }),
    response: z.object({
      date: z.string(),
      meals: z.array(mealOut),
      totals: z.object({
        kcal: z.number(), protein: z.number(), fat: z.number(), carbs: z.number(),
      }),
      days: z.array(daySummary),
      health: healthOut.nullable(),
      healthDays: z.array(healthOut),
      bodyRecords: z.array(bodyOut),
      weightHistory: z.array(z.object({
        date: z.string(),
        weightKg: z.number().nullable(),
        bodyFatPct: z.number().nullable(),
      })),
      sleepHistory: z.array(z.object({
        date: z.string(),
        sleepMinutes: z.number(),
        deepMinutes: z.number().nullable(),
        remMinutes: z.number().nullable(),
        coreMinutes: z.number().nullable(),
        awakeMinutes: z.number().nullable(),
        bedtime: z.string(),
        wakeTime: z.string(),
      })),
      recorded: z.array(recordedDay),
      target: targetOut,
      templates: z.array(templateOut),
      selectedTemplateId: z.number().nullable(),
      favorites: z.array(favoriteOut),
      dailyLog: dailyLogOut.nullable(),
      dailyLogs: z.array(dailyLogOut),
      supplementCountsKcal: z.boolean(),
      pendingEstimate: z.boolean(),
      prevDayMeals: z.array(mealOut),
      lastSyncAt: z.string().nullable(),
      syncPending: z.boolean(),
      syncStartedAt: z.string().nullable(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const all = await db
        .select()
        .from(schema.meals)
        .orderBy(asc(schema.meals.date), asc(schema.meals.sortOrder), asc(schema.meals.id));
      // Meals recorded straight into the DB may arrive out of order; show
      // them chronologically, with untimed historical meals in their usual
      // meal slot instead of dumped after every timed meal.
      const dayMeals = all.filter((r) => r.date === args.date).sort(byMealTime);
      const byDate = new Map<string, z.infer<typeof daySummary>>();
      for (const r of all) {
        const cur = byDate.get(r.date) ?? {
          date: r.date, kcal: 0, protein: 0, fat: 0, carbs: 0, mealCount: 0,
          mealTypes: [] as string[], hasPendingEstimate: false,
        };
        cur.kcal += r.kcal; cur.protein += r.protein; cur.fat += r.fat;
        cur.carbs += r.carbs; cur.mealCount += 1;
        if (!cur.mealTypes.includes(r.mealType)) cur.mealTypes.push(r.mealType);
        if (r.pendingEstimate === 1) cur.hasPendingEstimate = true;
        byDate.set(r.date, cur);
      }
      const supplementCountsKcal = (await getMeta(ctx, "supplement_counts_kcal")) !== "0";
      if (!supplementCountsKcal) {
        for (const r of all) {
          if (r.mealType === "补剂") {
            const cur = byDate.get(r.date);
            if (cur) cur.kcal -= r.kcal;
          }
        }
      }
      const days = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(-31);
      const totals = dayMeals.reduce(
        (t, r) => ({
          kcal: t.kcal + (supplementCountsKcal || r.mealType !== "补剂" ? r.kcal : 0),
          protein: t.protein + r.protein,
          fat: t.fat + r.fat, carbs: t.carbs + r.carbs,
        }),
        { kcal: 0, protein: 0, fat: 0, carbs: 0 },
      );
      const healthRows = await db
        .select()
        .from(schema.healthDays)
        .orderBy(asc(schema.healthDays.date));
      const healthDays = healthRows.slice(-31).map(toHealthOut);
      const bodyRows = await db
        .select()
        .from(schema.bodyRecords)
        .orderBy(asc(schema.bodyRecords.date), asc(schema.bodyRecords.id));
      const sleepHistory = healthRows
        .filter((h) => h.sleepMinutes != null && h.sleepMinutes > 0)
        .slice(-31)
        .map((h) => ({
          date: h.date,
          sleepMinutes: h.sleepMinutes ?? 0,
          deepMinutes: h.deepMinutes,
          remMinutes: h.remMinutes,
          coreMinutes: h.coreMinutes,
          awakeMinutes: h.awakeMinutes,
          bedtime: h.bedtime,
          wakeTime: h.wakeTime,
        }));
      // Every date that has anything recorded, for the calendar picker.
      const recordedMap = new Map<string, z.infer<typeof recordedDay>>();
      const recordedFor = (date: string) => {
        const cur = recordedMap.get(date) ?? {
          date, kcal: 0, mealCount: 0, hasHealth: false, hasBody: false,
        };
        recordedMap.set(date, cur);
        return cur;
      };
      for (const s of byDate.values()) {
        const r = recordedFor(s.date);
        r.kcal = s.kcal; r.mealCount = s.mealCount;
      }
      for (const h of healthRows) recordedFor(h.date).hasHealth = true;
      for (const b of bodyRows) recordedFor(b.date).hasBody = true;
      const photoRows = dayMeals.length
        ? await db.select().from(schema.mealPhotos)
            .where(inArray(schema.mealPhotos.mealId, dayMeals.map((m) => m.id)))
        : [];
      const photosByMeal = new Map<number, Array<{ id: number; kind: "餐前" | "餐后" | "其他"; url: string }>>();
      for (const ph of photoRows) {
        const url = await ctx.blobs.getUrl(ph.blobKey);
        const list = photosByMeal.get(ph.mealId) ?? [];
        list.push({ id: ph.id, kind: ph.kind, url });
        photosByMeal.set(ph.mealId, list);
      }
      const templateRows = await db.select().from(schema.targetTemplates)
        .orderBy(asc(schema.targetTemplates.sortOrder), asc(schema.targetTemplates.id));
      const selectedRaw = await getMeta(ctx, "selected_template_id");
      const selectedTemplateId = selectedRaw ? Number(selectedRaw) : null;
      const manualTarget = (await db.select().from(schema.dailyTargets)
        .where(eq(schema.dailyTargets.date, args.date)))[0];
      const selectedTemplate = templateRows.find((t) => t.id === selectedTemplateId);
      const target: z.infer<typeof targetOut> = manualTarget
        ? {
            kcal: manualTarget.kcal, proteinMin: manualTarget.proteinMin,
            fatMax: manualTarget.fatMax, carbsMax: manualTarget.carbsMax,
            source: "manual", templateId: manualTarget.templateId,
            templateName: templateRows.find((t) => t.id === manualTarget.templateId)?.name ?? "",
            note: manualTarget.note,
          }
        : selectedTemplate
          ? {
              kcal: selectedTemplate.kcal, proteinMin: selectedTemplate.proteinMin,
              fatMax: selectedTemplate.fatMax, carbsMax: selectedTemplate.carbsMax,
              source: "template", templateId: selectedTemplate.id,
              templateName: selectedTemplate.name, note: "",
            }
          : {
              kcal: null, proteinMin: 100, fatMax: null, carbsMax: null,
              source: "none", templateId: null, templateName: "", note: "",
            };
      const favoriteRows = await db.select().from(schema.favorites)
        .orderBy(asc(schema.favorites.sortOrder), asc(schema.favorites.id));
      const logRows = await db.select().from(schema.dailyLogs)
        .orderBy(asc(schema.dailyLogs.date));
      const toLogOut = (r: typeof schema.dailyLogs.$inferSelect): z.infer<typeof dailyLogOut> => ({
        date: r.date, waterMl: r.waterMl, fiberG: r.fiberG,
        bowelCount: r.bowelCount, bowelTime: r.bowelTime,
        bowelBleeding: r.bowelBleeding == null ? null : r.bowelBleeding === 1,
        note: r.note,
      });
      return {
        date: args.date,
        meals: dayMeals.map((m) => toOut(m, photosByMeal.get(m.id) ?? [])),
        totals,
        days,
        health: healthDays.find((h) => h.date === args.date)
          ?? healthRows.filter((h) => h.date === args.date).map(toHealthOut)[0]
          ?? null,
        healthDays,
        bodyRecords: bodyRows.slice(-180).map(toBodyOut),
        weightHistory: healthRows
          .filter((h) => h.weightKg != null || h.bodyFatPct != null)
          .slice(-180)
          .map((h) => ({ date: h.date, weightKg: h.weightKg, bodyFatPct: h.bodyFatPct })),
        sleepHistory,
        recorded: [...recordedMap.values()].sort((a, b) => a.date.localeCompare(b.date)),
        target,
        templates: templateRows.map((t) => ({
          id: t.id, name: t.name, kcal: t.kcal, proteinMin: t.proteinMin,
          fatMax: t.fatMax, carbsMax: t.carbsMax,
        })),
        selectedTemplateId,
        favorites: favoriteRows.map((f) => ({
          id: f.id, name: f.name, items: f.items, kcal: f.kcal,
          protein: f.protein, fat: f.fat, carbs: f.carbs, note: f.note,
        })),
        dailyLog: logRows.filter((r) => r.date === args.date).map(toLogOut)[0] ?? null,
        dailyLogs: logRows.slice(-31).map(toLogOut),
        supplementCountsKcal,
        pendingEstimate: dayMeals.some((m) => m.pendingEstimate === 1),
        prevDayMeals: all.filter((r) => {
          const d = new Date(`${args.date}T00:00:00`);
          d.setDate(d.getDate() - 1);
          const pad = (n: number) => String(n).padStart(2, "0");
          return r.date === `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
        }).sort(byMealTime).map((m) => toOut(m)),
        lastSyncAt: await getMeta(ctx, "last_sync_at"),
        syncPending: await isSyncPending(ctx),
        syncStartedAt: await getMeta(ctx, "sync_started_at"),
      };
    },
  }),

  addMeal: defineAction({
    description: "Adds a meal the user ate on a given date with its estimated calories and macros.",
    request: z.object({ date: dateStr }).extend(mealInput.shape),
    response: z.object({ id: z.number(), duplicated: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      if (args.clientKey) {
        const dup = (await db.select().from(schema.meals)
          .where(eq(schema.meals.clientKey, args.clientKey)))[0];
        if (dup) return { id: dup.id, duplicated: true };
      }
      const existing = await db.select().from(schema.meals).where(eq(schema.meals.date, args.date));
      const [row] = await db
        .insert(schema.meals)
        .values({
          date: args.date, ...mealValues(args), source: "manual",
          sortOrder: existing.length,
        })
        .returning();
      if (!row) throw new Error("保存失败，请重试");
      ctx.invalidateQueries();
      return { id: row.id, duplicated: false };
    },
  }),

  recordMeal: defineAction({
    description:
      "记录一餐时直接调用这个动作把餐写进数据库——数据库是饮食记录的单一数据源，面板立刻显示，不用等同步；饮食日志文件只作备份。同一天同餐次同时刻重复调用会更新原记录而不是重复记一餐。返回当日累计，方便直接回复 the user。",
    request: z.object({ date: dateStr }).extend(mealInput.shape),
    response: z.object({
      id: z.number(),
      updated: z.boolean(),
      totals: z.object({
        kcal: z.number(), protein: z.number(), fat: z.number(), carbs: z.number(),
      }),
      mealCount: z.number(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const existing = await db.select().from(schema.meals).where(eq(schema.meals.date, args.date));
      const dup = args.timeLabel
        ? existing.find((r) => r.mealType === args.mealType && r.timeLabel === args.timeLabel)
        : undefined;
      let id: number;
      if (dup) {
        await db
          .update(schema.meals)
          .set({
            items: args.items, kcal: args.kcal, protein: args.protein, fat: args.fat,
            carbs: args.carbs, note: args.note, source: "log", updatedAt: new Date(),
          })
          .where(eq(schema.meals.id, dup.id));
        id = dup.id;
      } else {
        const [row] = await db
          .insert(schema.meals)
          .values({
            date: args.date, ...mealValues(args), source: "log",
            sortOrder: existing.length,
          })
          .returning();
        if (!row) throw new Error("保存失败，请重试");
        id = row.id;
      }
      const day = await db.select().from(schema.meals).where(eq(schema.meals.date, args.date));
      const totals = day.reduce(
        (t, r) => ({
          kcal: t.kcal + r.kcal, protein: t.protein + r.protein,
          fat: t.fat + r.fat, carbs: t.carbs + r.carbs,
        }),
        { kcal: 0, protein: 0, fat: 0, carbs: 0 },
      );
      await setMeta(ctx, "last_sync_at", new Date().toISOString());
      ctx.invalidateQueries();
      return { id, updated: Boolean(dup), totals, mealCount: day.length };
    },
  }),

  updateMeal: defineAction({
    description: "Updates a meal's foods, calories, or macros after a correction.",
    request: z.object({ id: z.number().int().positive() }).extend(mealInput.shape),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.meals)
        .set((() => { const { clientKey: _ck, ...v } = mealValues(args); return { ...v, updatedAt: new Date() }; })())
        .where(eq(schema.meals.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteMeal: defineAction({
    description: "Deletes one meal record.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean(), meal: mealOut.nullable() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const row = (await db.select().from(schema.meals)
        .where(eq(schema.meals.id, args.id)))[0];
      await db.delete(schema.meals).where(eq(schema.meals.id, args.id));
      ctx.invalidateQueries();
      return { ok: true, meal: row ? toOut(row) : null };
    },
  }),

  addBodyRecord: defineAction({
    description: "Records the user's weight and optional body-fat percentage, waist, chest, or hip measurements for a date.",
    request: bodyInput,
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      if (
        args.weightKg == null && args.bodyFatPct == null && args.waistCm == null
        && args.chestCm == null && args.hipCm == null
      ) {
        throw new Error("至少填一项：体重、体脂率或围度");
      }
      const db = ctx.db<typeof schema>();
      const [row] = await db
        .insert(schema.bodyRecords)
        .values({
          date: args.date,
          weightKg: args.weightKg ?? null,
          bodyFatPct: args.bodyFatPct ?? null,
          waistCm: args.waistCm ?? null,
          chestCm: args.chestCm ?? null,
          hipCm: args.hipCm ?? null,
          note: args.note ?? "",
        })
        .returning();
      if (!row) throw new Error("保存失败，请重试");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  updateBodyRecord: defineAction({
    description: "Corrects one of the user's weight / body-measurement records.",
    request: z.object({ id: z.number().int().positive() }).extend(bodyInput.shape),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      if (
        args.weightKg == null && args.bodyFatPct == null && args.waistCm == null
        && args.chestCm == null && args.hipCm == null
      ) {
        throw new Error("至少填一项：体重、体脂率或围度");
      }
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.bodyRecords)
        .set({
          date: args.date,
          weightKg: args.weightKg ?? null,
          bodyFatPct: args.bodyFatPct ?? null,
          waistCm: args.waistCm ?? null,
          chestCm: args.chestCm ?? null,
          hipCm: args.hipCm ?? null,
          note: args.note ?? "",
          updatedAt: new Date(),
        })
        .where(eq(schema.bodyRecords.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteBodyRecord: defineAction({
    description: "Deletes one weight / body-measurement record.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.bodyRecords).where(eq(schema.bodyRecords.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  seedInitial: defineAction({
    description: "One-time import of the verified diet-log records; does nothing if meals already exist.",
    request: z.object({}),
    response: z.object({ seeded: z.number() }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const existing = await db.select().from(schema.meals).limit(1);
      if (existing.length > 0) return { seeded: 0 };
      let order = 0;
      for (const m of SEED) {
        await db.insert(schema.meals).values({
          date: m.date, mealType: m.mealType, timeLabel: m.timeLabel, items: m.items,
          kcal: m.kcal, protein: m.protein, fat: m.fat, carbs: m.carbs, note: m.note,
          source: "log", sortOrder: order++,
        });
      }
      await setMeta(ctx, "last_sync_at", new Date().toISOString());
      ctx.invalidateQueries();
      return { seeded: SEED.length };
    },
  }),

  saveSyncedDay: defineAction({
    description:
      "Saves one day's meals parsed from the user's diet log, replacing that day's log-sourced rows and keeping manual entries.",
    request: z.object({ date: dateStr, meals: z.array(mealInput).max(20) }),
    response: z.object({ saved: z.number() }),
    async handler(ctx, args) {
      const saved = await saveDietDay(ctx, args.date, args.meals);
      await setMeta(ctx, "last_sync_at", new Date().toISOString());
      // sync_pending stays on until the health step finishes (or goes stale),
      // so the UI keeps polling while the rest of the sync lands.
      ctx.invalidateQueries();
      return { saved };
    },
  }),

  saveHealthDays: defineAction({
    description:
      "Saves Apple Health daily metrics (steps, exercise, active/basal kcal, resting HR, HRV, SpO2, weight, body-fat percentage) synced from the user's iPhone, upserting by date.",
    request: z.object({ days: z.array(healthInput).max(120) }),
    response: z.object({ saved: z.number() }),
    async handler(ctx, args) {
      const saved = await saveHealth(ctx, args.days);
      await setMeta(ctx, "last_sync_at", new Date().toISOString());
      await setMeta(ctx, "sync_pending", "0");
      ctx.invalidateQueries();
      return { saved };
    },
  }),

  importSnapshot: defineAction({
    description:
      "Imports a verified snapshot aligning the dashboard with the user's diet log and Apple Health: replaces log-sourced meals for the given dates (manual entries kept) and upserts Apple Health daily metrics.",
    request: z.object({
      dietDays: z.array(z.object({
        date: dateStr,
        meals: z.array(mealInput).max(20),
      })).max(14),
      healthDays: z.array(healthInput).max(120),
    }),
    response: z.object({ dietDaysSaved: z.number(), healthDaysSaved: z.number() }),
    async handler(ctx, args) {
      let mealsSaved = 0;
      for (const d of args.dietDays) mealsSaved += await saveDietDay(ctx, d.date, d.meals);
      const healthDaysSaved = await saveHealth(ctx, args.healthDays);
      await setMeta(ctx, "last_sync_at", new Date().toISOString());
      await setMeta(ctx, "sync_pending", "0");
      ctx.invalidateQueries();
      return { dietDaysSaved: mealsSaved, healthDaysSaved };
    },
  }),

  // ---- V2.0: targets, templates, favorites, logs, photos, trial ----
  seedV2: defineAction({
    description: "One-time V2.0 setup: creates the five target templates (protein floor 100g, other values unconfigured) and the user's initial favorite-food candidates with only the nutrition values the user provided; does nothing if already set up.",
    request: z.object({}),
    response: z.object({ templates: z.number(), favorites: z.number() }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      let templates = 0;
      let favorites = 0;
      const existingTemplates = await db.select().from(schema.targetTemplates).limit(1);
      if (existingTemplates.length === 0) {
        const names = ["日常办公", "力量训练", "有氧训练", "休息恢复", "登山及高活动量"];
        for (let i = 0; i < names.length; i++) {
          await db.insert(schema.targetTemplates).values({
            name: names[i] ?? "", proteinMin: 100, sortOrder: i,
          });
          templates++;
        }
      }
      const existingFavorites = await db.select().from(schema.favorites).limit(1);
      if (existingFavorites.length === 0) {
        // Only values the user provided in the PRD; unprovided stays null (待估).
        const seed = [
          {
            name: "牛奶 250ml", items: "牛奶 250ml",
            kcal: null, protein: 16, fat: 18.8, carbs: null,
            note: "示例：按包装标签填写",
          },
          {
            name: "希腊酸奶", items: "希腊酸奶 1杯（135g）",
            kcal: 112.6, protein: 13.5, fat: 3.4, carbs: 7,
            note: "示例：按包装标签填写",
          },
          {
            name: "全麦吐司 1个", items: "全麦吐司 1个（约41.7g）",
            kcal: 169.8, protein: 3.1, fat: 8.3, carbs: 20.8,
            note: "示例：实际称重优先",
          },
        ];
        for (let i = 0; i < seed.length; i++) {
          const f = seed[i];
          if (f) await db.insert(schema.favorites).values({ ...f, sortOrder: i });
          favorites++;
        }
      }
      if (templates || favorites) ctx.invalidateQueries();
      return { templates, favorites };
    },
  }),

  completeFavoriteNutrition: defineAction({
    description: "Fills in the missing nutrition values for the user's toast and yogurt favorites from the user's diet ledger records; only empty fields are filled, values the user edited are kept.",
    request: z.object({}),
    response: z.object({ updated: z.array(z.string()) }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      // Values from the user's own diet ledger ( entries, cross-checked
      // against the rounded  toast entry): example values only.
      const fills = [
        {
          match: (name: string) => name.includes("全麦吐司") || name.includes("全麦面包"),
          kcal: 169.8, protein: 3.1, fat: 8.3, carbs: 20.8,
          note: "示例：实际称重优先",
        },
        {
          match: (name: string) => name.includes("希腊酸奶"),
          kcal: 112.6, protein: 13.5, fat: 3.4, carbs: 7,
          note: "示例：按包装标签填写",
        },
      ];
      const rows = await db.select().from(schema.favorites);
      const updated: string[] = [];
      for (const fill of fills) {
        const row = rows.find((r) => fill.match(r.name));
        if (!row) continue;
        const patch: Partial<typeof row> = {};
        if (row.kcal == null) patch.kcal = fill.kcal;
        if (row.protein == null) patch.protein = fill.protein;
        if (row.fat == null) patch.fat = fill.fat;
        if (row.carbs == null) patch.carbs = fill.carbs;
        if (Object.keys(patch).length === 0) continue;
        await db.update(schema.favorites)
          .set({ ...patch, note: fill.note, updatedAt: new Date() })
          .where(eq(schema.favorites.id, row.id));
        updated.push(row.name);
      }
      if (updated.length) ctx.invalidateQueries();
      return { updated };
    },
  }),

  setDailyTarget: defineAction({
    description: "Sets (or clears) one day's nutrition target snapshot: kcal budget, protein floor, fat/carbs caps; null means unconfigured. Past days keep their own snapshot.",
    request: z.object({
      date: dateStr, templateId: z.number().int().positive().nullable().default(null),
      note: z.string().trim().max(200).default(""), ...targetFields,
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const values = {
        date: args.date, templateId: args.templateId, kcal: args.kcal,
        proteinMin: args.proteinMin, fatMax: args.fatMax, carbsMax: args.carbsMax,
        note: args.note, updatedAt: new Date(),
      };
      await db.insert(schema.dailyTargets).values(values)
        .onConflictDoUpdate({ target: schema.dailyTargets.date, set: values });
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  clearDailyTarget: defineAction({
    description: "Removes one day's manual target snapshot so the selected template applies again.",
    request: z.object({ date: dateStr }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.dailyTargets).where(eq(schema.dailyTargets.date, args.date));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  updateTemplate: defineAction({
    description: "Edits a target template's kcal budget, protein floor, and fat/carbs caps (null = unconfigured).",
    request: z.object({
      id: z.number().int().positive(),
      name: z.string().trim().min(1).max(30), ...targetFields,
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db.update(schema.targetTemplates).set({
        name: args.name, kcal: args.kcal, proteinMin: args.proteinMin,
        fatMax: args.fatMax, carbsMax: args.carbsMax, updatedAt: new Date(),
      }).where(eq(schema.targetTemplates.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  copyTemplate: defineAction({
    description: "Duplicates a target template so the user can tweak the copy without changing the original.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const src = (await db.select().from(schema.targetTemplates)
        .where(eq(schema.targetTemplates.id, args.id)))[0];
      if (!src) throw new Error("模板不存在");
      const all = await db.select().from(schema.targetTemplates);
      const [row] = await db.insert(schema.targetTemplates).values({
        name: `${src.name}（副本）`, kcal: src.kcal, proteinMin: src.proteinMin,
        fatMax: src.fatMax, carbsMax: src.carbsMax, sortOrder: all.length,
      }).returning();
      if (!row) throw new Error("复制失败，请重试");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  selectTemplate: defineAction({
    description: "Selects which target template applies to days without a manual target (null = none).",
    request: z.object({ id: z.number().int().positive().nullable() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      await setMeta(ctx, "selected_template_id", args.id == null ? "" : String(args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setSupplementCounts: defineAction({
    description: "Sets whether supplement （补剂） calories count toward daily totals.",
    request: z.object({ counts: z.boolean() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      await setMeta(ctx, "supplement_counts_kcal", args.counts ? "1" : "0");
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  saveFavorite: defineAction({
    description: "Adds or updates a favorite food/combo; unknown nutrition values stay null （待估）, never zero.",
    request: z.object({ id: z.number().int().positive().optional() }).extend(favoriteInput.shape),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const values = {
        name: args.name, items: args.items, kcal: args.kcal, protein: args.protein,
        fat: args.fat, carbs: args.carbs, note: args.note, updatedAt: new Date(),
      };
      if (args.id) {
        await db.update(schema.favorites).set(values).where(eq(schema.favorites.id, args.id));
        ctx.invalidateQueries();
        return { id: args.id };
      }
      const all = await db.select().from(schema.favorites);
      const [row] = await db.insert(schema.favorites)
        .values({ ...values, sortOrder: all.length }).returning();
      if (!row) throw new Error("保存失败，请重试");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  deleteFavorite: defineAction({
    description: "Deletes one favorite food/combo.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.favorites).where(eq(schema.favorites.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  applyFavorite: defineAction({
    description: "Records a favorite food/combo as a meal on a date, scaled by quantity; idempotent via clientKey; missing nutrition marks the meal 待估.",
    request: z.object({
      favoriteId: z.number().int().positive(), date: dateStr, mealType,
      timeLabel: z.string().trim().max(40).default(""),
      quantity: z.number().min(0.1).max(20).default(1),
      clientKey: z.string().trim().max(80),
    }),
    response: z.object({ id: z.number(), duplicated: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const dup = (await db.select().from(schema.meals)
        .where(eq(schema.meals.clientKey, args.clientKey)))[0];
      if (dup) return { id: dup.id, duplicated: true };
      const fav = (await db.select().from(schema.favorites)
        .where(eq(schema.favorites.id, args.favoriteId)))[0];
      if (!fav) throw new Error("常吃组合不存在");
      const q = args.quantity;
      const scale = (v: number | null) => (v == null ? 0 : Math.round(v * q * 10) / 10);
      const pending = fav.kcal == null || fav.protein == null || fav.fat == null || fav.carbs == null;
      const existing = await db.select().from(schema.meals).where(eq(schema.meals.date, args.date));
      const [row] = await db.insert(schema.meals).values({
        date: args.date, mealType: args.mealType, timeLabel: args.timeLabel,
        items: q === 1 ? (fav.items || fav.name) : `${fav.items || fav.name} ×${q}`,
        kcal: scale(fav.kcal), protein: scale(fav.protein),
        fat: scale(fav.fat), carbs: scale(fav.carbs),
        note: fav.note, source: "manual", sortOrder: existing.length,
        clientKey: args.clientKey, pendingEstimate: pending ? 1 : 0,
        uncertainty: pending ? "常吃组合有营养项未提供，待估" : "",
      }).returning();
      if (!row) throw new Error("保存失败，请重试");
      ctx.invalidateQueries();
      return { id: row.id, duplicated: false };
    },
  }),

  copyMeal: defineAction({
    description: "Copies an existing meal to another date (e.g. yesterday's breakfast to today) with optional adjusted items/nutrition; the source meal is unchanged; idempotent via clientKey.",
    request: z.object({
      sourceId: z.number().int().positive(), date: dateStr,
      clientKey: z.string().trim().max(80),
      timeLabel: z.string().trim().max(40).default(""),
      items: z.string().trim().max(2000).optional(),
      kcal: z.number().min(0).max(10000).optional(),
      protein: z.number().min(0).max(1000).optional(),
      fat: z.number().min(0).max(1000).optional(),
      carbs: z.number().min(0).max(2000).optional(),
      note: z.string().trim().max(500).optional(),
    }),
    response: z.object({ id: z.number(), duplicated: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const dup = (await db.select().from(schema.meals)
        .where(eq(schema.meals.clientKey, args.clientKey)))[0];
      if (dup) return { id: dup.id, duplicated: true };
      const src = (await db.select().from(schema.meals)
        .where(eq(schema.meals.id, args.sourceId)))[0];
      if (!src) throw new Error("原餐次不存在");
      const existing = await db.select().from(schema.meals).where(eq(schema.meals.date, args.date));
      const [row] = await db.insert(schema.meals).values({
        date: args.date, mealType: src.mealType,
        timeLabel: args.timeLabel || src.timeLabel,
        items: args.items ?? src.items,
        kcal: args.kcal ?? src.kcal, protein: args.protein ?? src.protein,
        fat: args.fat ?? src.fat, carbs: args.carbs ?? src.carbs,
        note: args.note ?? src.note, source: "manual",
        sortOrder: existing.length, clientKey: args.clientKey,
        estimateLow: src.estimateLow, estimateHigh: src.estimateHigh,
        uncertainty: src.uncertainty, pendingEstimate: src.pendingEstimate,
      }).returning();
      if (!row) throw new Error("复制失败，请重试");
      ctx.invalidateQueries();
      return { id: row.id, duplicated: false };
    },
  }),

  correctMeal: defineAction({
    description: "Applies a post-meal correction (e.g. leftover rice) to an existing meal in place, recording what was corrected so it is not deducted twice; returns previous values for undo.",
    request: z.object({ id: z.number().int().positive() }).extend(mealInput.shape),
    response: z.object({ ok: z.boolean(), previous: mealOut.nullable() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const prev = (await db.select().from(schema.meals)
        .where(eq(schema.meals.id, args.id)))[0];
      if (!prev) throw new Error("餐次不存在");
      const { clientKey: _ck, ...values } = mealValues(args);
      await db.update(schema.meals).set({ ...values, updatedAt: new Date() })
        .where(eq(schema.meals.id, args.id));
      ctx.invalidateQueries();
      return { ok: true, previous: toOut(prev) };
    },
  }),

  saveDailyLog: defineAction({
    description: "Saves one day's hydration/fiber/digestion log (water ml, fiber g, bowel count/time, bleeding explicitly yes/no or unrecorded).",
    request: dailyLogInput,
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const values = {
        date: args.date, waterMl: args.waterMl, fiberG: args.fiberG,
        bowelCount: args.bowelCount, bowelTime: args.bowelTime,
        bowelBleeding: args.bowelBleeding == null ? null : args.bowelBleeding ? 1 : 0,
        note: args.note, updatedAt: new Date(),
      };
      await db.insert(schema.dailyLogs).values(values)
        .onConflictDoUpdate({ target: schema.dailyLogs.date, set: values });
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  uploadMealPhoto: defineAction({
    description: "Attaches a before/after meal photo to an existing meal record.",
    request: z.object({
      mealId: z.number().int().positive(),
      kind: z.enum(["餐前", "餐后", "其他"]).default("其他"),
      dataBase64: z.string().min(1).max(8_000_000),
      mimeType: z.string().trim().max(60),
    }),
    response: z.object({ id: z.number(), url: z.string() }),
    async handler(ctx, args) {
      if (!["image/jpeg", "image/png", "image/webp"].includes(args.mimeType)) {
        throw new Error("只支持 JPG/PNG/WebP 照片");
      }
      const bytes = Uint8Array.from(atob(args.dataBase64), (c) => c.charCodeAt(0));
      const key = `meal-photos/${args.mealId}-${Date.now()}`;
      await ctx.blobs.put(key, bytes, { contentType: args.mimeType });
      const db = ctx.db<typeof schema>();
      const [row] = await db.insert(schema.mealPhotos)
        .values({ mealId: args.mealId, kind: args.kind, blobKey: key }).returning();
      if (!row) throw new Error("照片保存失败");
      ctx.invalidateQueries();
      return { id: row.id, url: await ctx.blobs.getUrl(key) };
    },
  }),

  estimateTrial: defineAction({
    description: "Estimates next-meal options against today's remaining budget (trial only — nothing is recorded until the user confirms).",
    request: z.object({
      mealType,
      description: z.string().trim().max(500).default(""),
      exclude: z.array(z.string().max(80)).max(6).default([]),
      context: z.string().trim().max(600).default(""),
    }),
    response: z.object({
      candidates: z.array(z.object({
        name: z.string(), items: z.string(),
        kcal: z.number(), protein: z.number(), fat: z.number(), carbs: z.number(),
        kcalLow: z.number(), kcalHigh: z.number(),
        portionBasis: z.string(), note: z.string(),
      })),
    }),
    async handler(ctx, args) {
      const schemaOut = z.object({
        candidates: z.array(z.object({
          name: z.string().describe("方案名，如 整份牛肉面 / 半份面加青菜"),
          items: z.string().describe("食物明细，每行一种含份量"),
          kcal: z.number(), protein: z.number(), fat: z.number(), carbs: z.number(),
          kcalLow: z.number().describe("热量估算下限"),
          kcalHigh: z.number().describe("热量估算上限"),
          portionBasis: z.string().describe("份量依据，如 按一碗面约200g熟面估算"),
          note: z.string().describe("主要不确定性或搭配提示"),
        })).min(1).max(3),
      });
      const result = await ctx.inference.complete(
        [
          `为 the user 试算下一餐（${args.mealType}），给出 2 个可执行的候选方案。`,
          args.description
            ? `他想吃的是：${args.description}。两个方案应是同一食物的不同份量/搭配（如整份与减量版）。`
            : "他没指定食物：按剩余预算推荐清淡、少油、蛋白质足够的搭配。",
          args.context ? `今日现状：${args.context}` : "",
          args.exclude.length ? `不要再推荐这些：${args.exclude.join("、")}` : "",
          "营养估算要注明份量依据和热量区间，不要把估算说成精确值。用中文。",
        ].filter(Boolean).join("\n"),
        { schema: schemaOut, timeout_secs: 60 },
      );
      return result;
    },
  }),

  estimatePhoto: defineAction({
    description: "Estimates a meal's nutrition from a photo and returns the single follow-up question that most affects the estimate.",
    request: z.object({
      dataBase64: z.string().min(1).max(8_000_000),
      mimeType: z.string().trim().max(60),
      mealType,
      answer: z.string().trim().max(300).default(""),
    }),
    response: z.object({
      items: z.string(), kcal: z.number(), protein: z.number(),
      fat: z.number(), carbs: z.number(),
      kcalLow: z.number(), kcalHigh: z.number(),
      uncertainty: z.string(), followUp: z.string(),
    }),
    async handler(ctx, args) {
      if (args.mimeType !== "image/jpeg" && args.mimeType !== "image/png") {
        throw new Error("照片估算只支持 JPG/PNG");
      }
      const schemaOut = z.object({
        items: z.string().describe("识别到的食物，每行一种含估算份量"),
        kcal: z.number(), protein: z.number(), fat: z.number(), carbs: z.number(),
        kcalLow: z.number(), kcalHigh: z.number(),
        uncertainty: z.string().describe("主要误差来源，如用油量、剩余量"),
        followUp: z.string().describe("只问最影响估算的一项，如 米饭剩了多少？已能确定就留空"),
      });
      return await ctx.inference.complete(
        [
          `估算这张${args.mealType}照片的营养。区分原盛量与实吃量（餐后照看剩余）。`,
          args.answer ? `the user 补充：${args.answer}。据此修正估算，followUp 留空。` : "只追问最影响估算的一项。",
          "用中文，注明估算区间，不要假装精确。",
        ].join("\n"),
        {
          schema: schemaOut, timeout_secs: 60,
          images: [{ dataBase64: args.dataBase64, mimeType: args.mimeType }],
        },
      );
    },
  }),

  syncFromLog: defineAction({
    description:
      "Asks the user's agent to re-read the user's diet log files and Apple Health daily metrics and sync both into tthe user's dashboard. scope=quick (the in-page 刷新 button) syncs only today; scope=full (the daily cron, the default) syncs the last 7 diet days, 14 sleep nights, and 90 health days.",
    request: z.object({ scope: z.enum(["quick", "full"]).default("full") }),
    response: z.object({ ok: z.boolean(), message: z.string() }),
    async handler(ctx, args) {
      if (await isSyncPending(ctx)) {
        return { ok: true, message: "正在同步最新记录，稍等片刻" };
      }
      await setMeta(ctx, "sync_pending", "1");
      await setMeta(ctx, "sync_started_at", new Date().toISOString());
      const quick = args.scope === "quick";
      const result = await ctx.agent.spawnTask(
        [
          quick
            ? "快速同步 the user 今天的饮食与健康记录到「健康全景视图」空间（slug: yin-shi-re-liang-kan-ban）。这是他刚点页面上的「刷新」，他在等着看页面变化，所以只做下面三步、不要扩大范围（不要读其他日期的饮食文件、不要读 14 晚睡眠、不要读 90 天健康指标——那些由每天早上的全量同步负责），每一步做完立刻保存，不要攒齐了一起存。"
            : "同步 the user 的饮食与健康记录到「健康全景视图」空间（slug: yin-shi-re-liang-kan-ban）。顺序很重要：今天的饮食最先落库，不要把所有数据都解析完再一起保存（ 晚餐就是这样等了几分钟才出现，他以为刷新没用）。",
          `第一步，立刻做：只读 ~/workspace/goals/goal-3/hidden_files/diet-log/${todayShanghai()}.md（今天，Asia/Shanghai），解析今天全部餐次，马上调用该空间的 saveSyncedDay 保存今天，参数 { date: '${todayShanghai()}', meals: [{ mealType, timeLabel, items, kcal, protein, fat, carbs, note }] }，items 用换行分隔每种食物。今天文件不存在就跳过这步。`,
          "注意饮食文件里可能有多个「当日累计」小节（每记一餐就更新一次）：累计小节不是餐，不要当餐保存，也不要看到累计就停——累计之后可能还有新加的餐（比如晚餐写在「截至午餐」的累计之后），必须读到文件末尾，把每一餐都算上。",
          ...(quick
            ? []
            : ["第二步：再读同一目录下最近 7 天里其余日期的 YYYY-MM-DD.md（没有的日期跳过），逐日调用 saveSyncedDay 保存。"]),
          "每餐解析：餐次（早餐/午餐/晚餐/加餐/补剂/其他；下午加餐记为加餐，营养补剂记为补剂）、时间（如 08:50，没有就留空）、食物明细（每行一种食物，含份量）、本餐合计的热量 kcal、蛋白质 g、脂肪 g、碳水 g、备注（估算不确定性等，没有就留空）。",
          "只同步文件里真实记录的餐，不要编造；某天文件不存在就不要调用。",
          "数据库是饮食记录的单一数据源，日志文件只是备份：记一餐时已经直接写库了。所以保存某天之前先调用 getDashboard 看那天库里已有的餐；文件和库里同餐次同时刻的餐数值不一致时以库为准（把库里的数值原样放进 saveSyncedDay 的 meals，不要用日志的旧数值覆盖），文件里有而库里没有的餐才补进去。",
          quick
            ? "再读取昨晚的睡眠记录（Apple Health 睡眠会话，查询时起始日期要包含前一晚）：归到今天的 date，填 sleepMinutes（实际睡着总分钟数）、deepMinutes（深睡）、remMinutes（快速眼动）、coreMinutes（核心睡眠）、awakeMinutes（清醒），bedtime 和 wakeTime 填本地时间 HH:MM。连接器给的是秒就换算成分钟；某个分期没有就传 null，昨晚完全没睡眠记录就全部传 null、bedtime/wakeTime 传空字符串。把睡眠字段合并进今天那一条一起保存。"
            : "再读取最近 14 晚的睡眠记录（Apple Health 睡眠会话，查询时起始日期要包含前一晚）：每晚归到醒来那天的 date，填 sleepMinutes（实际睡着总分钟数）、deepMinutes（深睡）、remMinutes（快速眼动）、coreMinutes（核心睡眠）、awakeMinutes（清醒），bedtime 和 wakeTime 填本地时间 HH:MM。连接器给的是秒就换算成分钟；某个分期没有就传 null，那晚完全没睡眠记录就全部传 null、bedtime/wakeTime 传空字符串。把睡眠字段合并进对应日期的那一条一起保存。",
          quick
            ? "最后读 Apple Health 今天和昨天的每日指标，读完立刻保存：当天数据是 iPhone 分批上传的，读得越早、保存得越晚，和手机上的数字差得越多（ 面板活动热量 384、手机已 560+）。先用连接器 status 看 daily-metrics 的 latest_datetime（UTC，换算成 Asia/Shanghai），再读今昨两天的每日指标（某天完全没有数据就不要传那天，避免零值覆盖已有记录）。字段对应：steps=step_count，exerciseMinutes=apple_exercise_time_sum，activeKcal=active_energy_burned_kcal（全天活动热量总和，不是单次锻炼的热量），basalKcal=basal_energy_burned_kcal，restingHr=resting_hr_average_bpm，hrvMs=heart_rate_variability_ms，spo2Pct=oxygen_saturation_average×100，weightKg/bodyFatPct 每天取最后一次记录；没有的项传 null。"
            : "Apple Health 每日指标放在最后读、读完立刻保存：当天数据是 iPhone 分批上传的，读得越早、保存得越晚，和手机上的数字差得越多（ 就出现过面板活动热量 314、手机已 560+ 的情况）。先用连接器 status 看 daily-metrics 的 latest_datetime（UTC，换算成 Asia/Shanghai），再读取最近 90 天的每日指标（为了体重趋势能看几个月；某天完全没有数据就不要传那天，避免零值覆盖已有记录）。字段对应：steps=step_count，exerciseMinutes=apple_exercise_time_sum，activeKcal=active_energy_burned_kcal（全天活动热量总和，不是单次锻炼的热量），basalKcal=basal_energy_burned_kcal，restingHr=resting_hr_average_bpm，hrvMs=heart_rate_variability_ms，spo2Pct=oxygen_saturation_average×100，weightKg/bodyFatPct 每天取最后一次记录；没有的项传 null。",
          "今天的 steps / exerciseMinutes / activeKcal 还要和小时数据对一遍：连接器的每日聚合常常滞后于小时桶（ 晚每日总量活动热量只有 384，小时桶求和已超过 560，和手机一致）。如果连接器能按小时读今天的步数、运动分钟、活动热量，把小时桶求和，与每日总量比较、取较大者保存；读不到小时数据就用每日总量。",
          "今天那条的 note 必须写明数据截至时间，格式「数据截至 HH:MM，当日未完」（HH:MM 用上面 latest_datetime 换算的上海时间）；如果 coverage.complete 为 false，note 里再加上「部分时段未同步」。历史日期 note 留空（同步起始日等特殊情况除外）。",
          "然后立刻调用该空间的 saveHealthDays 动作保存：参数 { days: [{ date, steps, exerciseMinutes, activeKcal, basalKcal, restingHr, hrvMs, spo2Pct, weightKg, bodyFatPct, sleepMinutes, deepMinutes, remMinutes, coreMinutes, awakeMinutes, bedtime, wakeTime, note }] }。Apple Health 读不到就调用 saveHealthDays 传空数组 { days: [] } 表示同步结束，不要编造数据。",
          "全部保存完即可结束，不需要给 the user 发消息。",
        ].join("\n"),
        { expectsAction: "saveSyncedDay" },
      );
      if (!result.ok) {
        await setMeta(ctx, "sync_pending", "0");
        return { ok: false, message: "同步没能启动，稍后再试" };
      }
      ctx.invalidateQueries();
      return { ok: true, message: "正在从饮食记录同步，稍等片刻刷新" };
    },
  }),
} satisfies ActionsModule;

