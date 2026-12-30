ALTER TABLE health_days ADD COLUMN sleep_minutes real;
--> statement-breakpoint
ALTER TABLE health_days ADD COLUMN deep_minutes real;
--> statement-breakpoint
ALTER TABLE health_days ADD COLUMN rem_minutes real;
--> statement-breakpoint
ALTER TABLE health_days ADD COLUMN core_minutes real;
--> statement-breakpoint
ALTER TABLE health_days ADD COLUMN awake_minutes real;
--> statement-breakpoint
ALTER TABLE health_days ADD COLUMN bedtime text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE health_days ADD COLUMN wake_time text NOT NULL DEFAULT '';
