CREATE TABLE body_records (
  id integer PRIMARY KEY AUTOINCREMENT,
  date text NOT NULL,
  weight_kg real,
  body_fat_pct real,
  waist_cm real,
  chest_cm real,
  hip_cm real,
  note text NOT NULL DEFAULT '',
  created_at integer NOT NULL,
  updated_at integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX body_records_date_idx ON body_records (date);
