ALTER TABLE meals ADD COLUMN client_key TEXT;
--> statement-breakpoint
ALTER TABLE meals ADD COLUMN estimate_low REAL;
--> statement-breakpoint
ALTER TABLE meals ADD COLUMN estimate_high REAL;
--> statement-breakpoint
ALTER TABLE meals ADD COLUMN uncertainty TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE meals ADD COLUMN pending_estimate INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE meals ADD COLUMN correction_note TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE UNIQUE INDEX meals_client_key_idx ON meals (client_key) WHERE client_key IS NOT NULL;
--> statement-breakpoint
CREATE TABLE daily_targets (
  date TEXT PRIMARY KEY,
  template_id INTEGER,
  kcal REAL,
  protein_min REAL,
  fat_max REAL,
  carbs_max REAL,
  note TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE target_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  kcal REAL,
  protein_min REAL,
  fat_max REAL,
  carbs_max REAL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE favorites (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  items TEXT NOT NULL DEFAULT '',
  kcal REAL,
  protein REAL,
  fat REAL,
  carbs REAL,
  note TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE daily_logs (
  date TEXT PRIMARY KEY,
  water_ml REAL,
  fiber_g REAL,
  bowel_count INTEGER,
  bowel_time TEXT NOT NULL DEFAULT '',
  bowel_bleeding INTEGER,
  note TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE meal_photos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  meal_id INTEGER NOT NULL,
  kind TEXT NOT NULL DEFAULT '其他',
  blob_key TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
