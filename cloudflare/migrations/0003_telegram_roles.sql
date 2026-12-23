CREATE TABLE IF NOT EXISTS telegram_role_chats (
  chat_id TEXT NOT NULL CHECK (length(chat_id) BETWEEN 1 AND 20),
  role TEXT NOT NULL CHECK (role IN ('admin', 'kitchen', 'owner')),
  created_at TEXT NOT NULL,
  PRIMARY KEY (chat_id, role)
);

CREATE INDEX IF NOT EXISTS telegram_role_lookup_idx ON telegram_role_chats(role, chat_id);
