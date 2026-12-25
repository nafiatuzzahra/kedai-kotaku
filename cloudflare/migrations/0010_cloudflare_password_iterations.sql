ALTER TABLE admin_accounts
ADD COLUMN password_iterations INTEGER NOT NULL DEFAULT 310000 CHECK (password_iterations > 0);
