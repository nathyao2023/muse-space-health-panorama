import { integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const meals = sqliteTable("meals", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  date: text("date").notNull(),
  mealType: text("meal_type", {
    enum: ["早餐", "午餐", "晚餐", "加餐", "补剂", "其他"],
  }).notNull(),
  timeLabel: text("time_label").notNull().default(""),
  items: text("items").notNull().default(""),
  kcal: real("kcal").notNull().default(0),
  protein: real("protein").notNull().default(0),
  fat: real("fat").notNull().default(0),
  carbs: real("carbs").notNull().default(0),
  note: text("note").notNull().default(""),
  source: text("source", { enum: ["log", "manual"] }).notNull().default("manual"),
  sortOrder: integer("sort_order").notNull().default(0),
  clientKey: text("client_key"),
  estimateLow: real("estimate_low"),
  estimateHigh: real("estimate_high"),
  uncertainty: text("uncertainty").notNull().default(""),
  pendingEstimate: integer("pending_estimate").notNull().default(0),
  correctionNote: text("correction_note").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const healthDays = sqliteTable("health_days", {
  date: text("date").primaryKey(),
  steps: integer("steps").notNull().default(0),
  exerciseMinutes: real("exercise_minutes").notNull().default(0),
  activeKcal: real("active_kcal").notNull().default(0),
  basalKcal: real("basal_kcal").notNull().default(0),
  restingHr: real("resting_hr"),
  hrvMs: real("hrv_ms"),
  spo2Pct: real("spo2_pct"),
  weightKg: real("weight_kg"),
  bodyFatPct: real("body_fat_pct"),
  sleepMinutes: real("sleep_minutes"),
  deepMinutes: real("deep_minutes"),
  remMinutes: real("rem_minutes"),
  coreMinutes: real("core_minutes"),
  awakeMinutes: real("awake_minutes"),
  bedtime: text("bedtime").notNull().default(""),
  wakeTime: text("wake_time").notNull().default(""),
  note: text("note").notNull().default(""),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const bodyRecords = sqliteTable("body_records", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  date: text("date").notNull(),
  weightKg: real("weight_kg"),
  bodyFatPct: real("body_fat_pct"),
  waistCm: real("waist_cm"),
  chestCm: real("chest_cm"),
  hipCm: real("hip_cm"),
  note: text("note").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Daily nutrition target snapshot (V2.0). A row exists only when the user set
// that day's target by hand; otherwise the selected template applies.
export const dailyTargets = sqliteTable("daily_targets", {
  date: text("date").primaryKey(),
  templateId: integer("template_id"),
  kcal: real("kcal"),
  proteinMin: real("protein_min"),
  fatMax: real("fat_max"),
  carbsMax: real("carbs_max"),
  note: text("note").notNull().default(""),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Target templates. kcal/fat start unconfigured (null) until the user
// confirms values — PRD demo numbers must never enter personal settings.
export const targetTemplates = sqliteTable("target_templates", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  kcal: real("kcal"),
  proteinMin: real("protein_min"),
  fatMax: real("fat_max"),
  carbsMax: real("carbs_max"),
  sortOrder: integer("sort_order").notNull().default(0),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// 常吃食物与组合. Nutrition nullable: unprovided stays null (待估), never 0.
export const favorites = sqliteTable("favorites", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  items: text("items").notNull().default(""),
  kcal: real("kcal"),
  protein: real("protein"),
  fat: real("fat"),
  carbs: real("carbs"),
  note: text("note").notNull().default(""),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Digestion / hydration. bowelBleeding: null=not recorded, 0=none, 1=yes.
export const dailyLogs = sqliteTable("daily_logs", {
  date: text("date").primaryKey(),
  waterMl: real("water_ml"),
  fiberG: real("fiber_g"),
  bowelCount: integer("bowel_count"),
  bowelTime: text("bowel_time").notNull().default(""),
  bowelBleeding: integer("bowel_bleeding"),
  note: text("note").notNull().default(""),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const mealPhotos = sqliteTable("meal_photos", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  mealId: integer("meal_id").notNull(),
  kind: text("kind", { enum: ["餐前", "餐后", "其他"] }).notNull().default("其他"),
  blobKey: text("blob_key").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const meta = sqliteTable("meta", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});
