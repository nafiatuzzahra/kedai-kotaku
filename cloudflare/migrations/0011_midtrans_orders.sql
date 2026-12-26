ALTER TABLE orders
ADD COLUMN is_midtrans INTEGER NOT NULL DEFAULT 0 CHECK (is_midtrans IN (0, 1));
