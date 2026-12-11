// Dressing virtuel — schéma.
//
// garments : les vêtements photographiés par l'utilisateur. La photo vit dans
// ctx.blobs (image_blob_key) ; les champs de classement sont remplis par
// l'inférence vision. status = 'pending' tant que le classement n'a pas abouti,
// 'classified' ensuite. Les champs restent modifiables par l'utilisateur.
// outfits : les tenues proposées par le coach, avec le verdict de
// l'utilisateur (liked / disliked / worn) qui sert d'apprentissage.
// weather_cache : un seul snapshot météo (Charleville-Mézières), écrasé à
// chaque rafraîchissement.
// settings : paires clé/valeur, dont le profil de style éditable.

import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const CATEGORIES = ["haut", "bas", "veste", "chaussures", "accessoire"] as const;
export const SEASONS = ["printemps", "ete", "automne", "hiver", "toutes"] as const;

export const garments = sqliteTable("garments", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name"),
  category: text("category", { enum: CATEGORIES }),
  color: text("color"),
  colorHex: text("color_hex"),
  season: text("season", { enum: SEASONS }),
  material: text("material"),
  style: text("style"),
  notes: text("notes"),
  favorite: integer("favorite").notNull().default(0),
  imageBlobKey: text("image_blob_key").notNull(),
  status: text("status", { enum: ["pending", "classified"] })
    .notNull()
    .default("pending"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const outfits = sqliteTable("outfits", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  // JSON array of garment ids, in display order.
  garmentIds: text("garment_ids").notNull(),
  occasion: text("occasion").notNull(),
  title: text("title").notNull(),
  rationale: text("rationale").notNull(),
  weatherJson: text("weather_json"),
  verdict: text("verdict", { enum: ["liked", "disliked", "worn"] }),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const weatherCache = sqliteTable("weather_cache", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  payload: text("payload").notNull(),
  asOf: integer("as_of", { mode: "timestamp_ms" }).notNull(),
});

export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});
