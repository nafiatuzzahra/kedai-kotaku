import { writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import food from "../src/data/makanan.js";
import drinks from "../src/data/minuman.js";

const outputPath = resolve(dirname(fileURLToPath(import.meta.url)), "../cloudflare/migrations/0002_seed_menu.sql");
const sqlText = (value) => `'${String(value).replace(/'/g, "''")}'`;
const rows = [...food, ...drinks].map((item) => (
  `INSERT INTO menu_items (id, category, menu_json, available, updated_at) VALUES (${sqlText(item.id)}, ${sqlText(item.category)}, ${sqlText(JSON.stringify(item))}, 1, datetime('now'));`
));
const contents = [
  "-- Generated from src/data/makanan.js and src/data/minuman.js.",
  "-- Keep this initial seed migration immutable after it has been applied.",
  ...rows,
  "",
].join("\n");

await writeFile(outputPath, contents, "utf8");
console.log(`Generated ${rows.length} menu records in ${outputPath}`);
