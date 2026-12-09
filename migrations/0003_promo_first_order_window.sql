ALTER TABLE promo_entries ADD COLUMN first_order_at INTEGER;
ALTER TABLE orders ADD COLUMN promo_order_number INTEGER;

WITH ranked_orders AS (
  SELECT id, ROW_NUMBER() OVER (
    PARTITION BY promo_entry_id
    ORDER BY created_at, id
  ) AS order_number
  FROM orders
  WHERE promo_entry_id IS NOT NULL AND status IN ('pending', 'accepted')
)
UPDATE orders
SET promo_order_number = (
  SELECT order_number FROM ranked_orders WHERE ranked_orders.id = orders.id
)
WHERE id IN (SELECT id FROM ranked_orders);

UPDATE promo_entries
SET first_order_at = (
      SELECT MIN(COALESCE(accepted_at, created_at)) FROM orders
      WHERE orders.promo_entry_id = promo_entries.id AND orders.status = 'accepted'
    ),
    expires_at = (
      SELECT MIN(COALESCE(accepted_at, created_at)) + 2592000000 FROM orders
      WHERE orders.promo_entry_id = promo_entries.id AND orders.status = 'accepted'
    )
WHERE EXISTS (
  SELECT 1 FROM orders
  WHERE orders.promo_entry_id = promo_entries.id AND orders.status = 'accepted'
);

UPDATE promo_entries
SET expires_at = 9007199254740991
WHERE first_order_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS orders_unique_promo_order_idx
  ON orders (promo_entry_id, promo_order_number)
  WHERE promo_entry_id IS NOT NULL
    AND promo_order_number IS NOT NULL
    AND status IN ('pending', 'accepted');
