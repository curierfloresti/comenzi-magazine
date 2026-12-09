DELETE FROM promo_entries
WHERE id IN (
  SELECT older.id
  FROM promo_entries AS older
  JOIN promo_entries AS newer ON newer.phone_hash = older.phone_hash
  WHERE newer.entered_at > older.entered_at
    OR (newer.entered_at = older.entered_at AND newer.id > older.id)
);

CREATE UNIQUE INDEX IF NOT EXISTS promo_entries_phone_idx
  ON promo_entries (phone_hash);

UPDATE orders
SET status = 'rejected'
WHERE status = 'pending'
  AND promo_entry_id IS NOT NULL
  AND id IN (
    SELECT older.id
    FROM orders AS older
    JOIN orders AS newer ON newer.promo_entry_id = older.promo_entry_id
    WHERE older.status = 'pending'
      AND newer.status = 'pending'
      AND (
        newer.created_at > older.created_at
        OR (newer.created_at = older.created_at AND newer.id > older.id)
      )
  );

CREATE UNIQUE INDEX IF NOT EXISTS orders_one_pending_promo_idx
  ON orders (promo_entry_id)
  WHERE promo_entry_id IS NOT NULL AND status = 'pending';
