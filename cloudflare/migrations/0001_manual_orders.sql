CREATE TABLE IF NOT EXISTS menu_items (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  menu_json TEXT NOT NULL,
  available INTEGER NOT NULL DEFAULT 1 CHECK (available IN (0, 1)),
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS orders (
  order_number TEXT PRIMARY KEY,
  customer_name TEXT NOT NULL,
  customer_phone TEXT NOT NULL,
  service_mode TEXT NOT NULL CHECK (service_mode IN ('makan-di-tempat', 'bawa-pulang', 'antar')),
  delivery_address TEXT NOT NULL DEFAULT '',
  delivery_location TEXT NOT NULL DEFAULT '',
  items_json TEXT NOT NULL,
  subtotal INTEGER NOT NULL CHECK (subtotal >= 0),
  shipping_fee INTEGER NOT NULL DEFAULT 0 CHECK (shipping_fee >= 0),
  total INTEGER NOT NULL CHECK (total >= 0),
  payment_mode TEXT NOT NULL CHECK (payment_mode IN ('manual')),
  status TEXT NOT NULL CHECK (status IN ('MENUNGGU_PEMBAYARAN', 'LUNAS', 'SELESAI', 'KEDALUWARSA', 'BATAL')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS orders_created_at_idx ON orders(created_at DESC);
CREATE INDEX IF NOT EXISTS orders_status_created_at_idx ON orders(status, created_at DESC);

CREATE TABLE IF NOT EXISTS order_events (
  id TEXT PRIMARY KEY,
  order_number TEXT NOT NULL REFERENCES orders(order_number),
  old_status TEXT,
  new_status TEXT NOT NULL,
  actor TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS order_events_order_idx ON order_events(order_number, created_at DESC);

CREATE TABLE IF NOT EXISTS order_rate_limits (
  phone_hash TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  order_count INTEGER NOT NULL CHECK (order_count >= 0)
);

INSERT OR IGNORE INTO settings (key, value_json, updated_at)
VALUES ('store', '{"ordersOpen":true,"manualQrisUrl":"/qris-manual.jpeg"}', datetime('now'));
