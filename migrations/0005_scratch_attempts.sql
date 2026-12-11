CREATE TABLE IF NOT EXISTS scratch_attempts (
  browser_hash TEXT NOT NULL,
  draw_date TEXT NOT NULL,
  won INTEGER NOT NULL CHECK (won IN (0, 1)),
  promo_code TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (browser_hash, draw_date),
  CHECK ((won = 1 AND promo_code IS NOT NULL) OR (won = 0 AND promo_code IS NULL))
);
