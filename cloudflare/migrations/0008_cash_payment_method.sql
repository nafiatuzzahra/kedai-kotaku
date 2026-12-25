ALTER TABLE orders
ADD COLUMN payment_method TEXT NOT NULL DEFAULT 'qris'
CHECK (payment_method IN ('qris', 'cash'));
