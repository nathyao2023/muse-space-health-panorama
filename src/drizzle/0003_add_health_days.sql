CREATE TABLE health_days (
  date TEXT PRIMARY KEY,
  steps INTEGER NOT NULL DEFAULT 0,
  exercise_minutes REAL NOT NULL DEFAULT 0,
  active_kcal REAL NOT NULL DEFAULT 0,
  basal_kcal REAL NOT NULL DEFAULT 0,
  resting_hr REAL,
  hrv_ms REAL,
  spo2_pct REAL,
  weight_kg REAL,
  note TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL
);
