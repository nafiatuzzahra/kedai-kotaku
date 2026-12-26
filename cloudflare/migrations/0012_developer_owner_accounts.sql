CREATE TABLE admin_accounts_with_developer (
  username TEXT PRIMARY KEY,
  role TEXT NOT NULL UNIQUE CHECK (role IN ('developer', 'owner', 'operator')),
  password_salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  session_version INTEGER NOT NULL DEFAULT 0 CHECK (session_version >= 0),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  password_iterations INTEGER NOT NULL DEFAULT 310000 CHECK (password_iterations > 0)
);

INSERT INTO admin_accounts_with_developer (
  username, role, password_salt, password_hash, session_version, enabled,
  created_at, updated_at, password_iterations
)
SELECT
  username,
  CASE WHEN role = 'owner' THEN 'developer' ELSE role END,
  password_salt, password_hash, session_version, enabled,
  created_at, updated_at, password_iterations
FROM admin_accounts;

DROP TABLE admin_accounts;
ALTER TABLE admin_accounts_with_developer RENAME TO admin_accounts;
