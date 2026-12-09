CREATE TABLE IF NOT EXISTS promo_entries (
  id TEXT PRIMARY KEY,
  phone_hash TEXT NOT NULL,
  phone TEXT NOT NULL,
  code TEXT NOT NULL,
  promo_type TEXT NOT NULL CHECK (promo_type IN ('instant', 'order_reward', 'combined')),
  discount INTEGER NOT NULL CHECK (discount >= 0),
  reward INTEGER NOT NULL CHECK (reward >= 0),
  reward_order INTEGER NOT NULL CHECK (reward_order BETWEEN 2 AND 10),
  entered_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  UNIQUE (phone_hash, code)
);

CREATE INDEX IF NOT EXISTS promo_entries_expiry_idx
  ON promo_entries (expires_at);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('pending', 'accepted', 'rejected')),
  promo_entry_id TEXT,
  promo_code TEXT,
  delivery_fee INTEGER NOT NULL CHECK (delivery_fee >= 0),
  delivery_discount INTEGER NOT NULL CHECK (delivery_discount >= 0),
  loyalty_bonus INTEGER NOT NULL CHECK (loyalty_bonus >= 0),
  created_at INTEGER NOT NULL,
  accepted_at INTEGER
);

CREATE INDEX IF NOT EXISTS orders_promo_progress_idx
  ON orders (promo_entry_id, status, accepted_at);
