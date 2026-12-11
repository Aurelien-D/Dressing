DROP TABLE entries;
--> statement-breakpoint
DROP TABLE entry_details;
--> statement-breakpoint
CREATE TABLE garments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT,
  category TEXT,
  color TEXT,
  color_hex TEXT,
  season TEXT,
  material TEXT,
  style TEXT,
  notes TEXT,
  favorite INTEGER NOT NULL DEFAULT 0,
  image_blob_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE outfits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  garment_ids TEXT NOT NULL,
  occasion TEXT NOT NULL,
  title TEXT NOT NULL,
  rationale TEXT NOT NULL,
  weather_json TEXT,
  verdict TEXT,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE weather_cache (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  payload TEXT NOT NULL,
  as_of INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
