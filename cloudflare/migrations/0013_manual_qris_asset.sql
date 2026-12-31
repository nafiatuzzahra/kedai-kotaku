UPDATE settings
SET value_json = json_set(value_json, '$.manualQrisUrl', '/qris-manual.png'),
    updated_at = datetime('now')
WHERE key = 'store'
  AND COALESCE(json_extract(value_json, '$.manualQrisUrl'), '') IN ('/qris-manual.jpeg', '/qris-manual.svg');
