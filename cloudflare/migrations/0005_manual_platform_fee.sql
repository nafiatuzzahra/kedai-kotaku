ALTER TABLE orders ADD COLUMN platform_fee INTEGER NOT NULL DEFAULT 500 CHECK (platform_fee >= 0);

UPDATE settings
SET value_json = json_set(value_json, '$.paymentMode', 'manual'),
    updated_at = datetime('now')
WHERE key = 'store';
