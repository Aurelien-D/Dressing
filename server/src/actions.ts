// Actions du Dressing virtuel.
//
// Flux principal : l'utilisateur envoie une photo (addGarment) ; la photo est
// stockée dans ctx.blobs, puis classée automatiquement par ctx.inference
// (vision). Aucune saisie manuelle n'est requise ; tous les champs restent
// modifiables ensuite (updateGarment). Si le classement échoue, le vêtement
// est conservé avec status 'pending' et classifyGarment permet de réessayer.
//
// Le coach (suggestOutfit) compose une tenue à partir des vêtements classés,
// de la météo du jour à Charleville-Mézières (Open-Meteo, snapshot en base),
// du profil de style éditable et des verdicts passés (rateOutfit).

import {
defineAction,
z,
type ActionsModule,
type Ctx,
} from "@hatch/space-sdk";
import { desc, eq } from "drizzle-orm";
import * as schema from "./schema";

const CATEGORIES = schema.CATEGORIES;
const SEASONS = schema.SEASONS;

// ---------------------------------------------------------------------------
// Formes partagées
// ---------------------------------------------------------------------------

const garmentOut = z.object({
  id: z.number(),
  name: z.string().nullable(),
  category: z.enum(CATEGORIES).nullable(),
  color: z.string().nullable(),
  colorHex: z.string().nullable(),
  season: z.enum(SEASONS).nullable(),
  material: z.string().nullable(),
  style: z.string().nullable(),
  notes: z.string().nullable(),
  favorite: z.boolean(),
  status: z.enum(["pending", "classified"]),
  imageUrl: z.string(),
  createdAt: z.string(),
});

type GarmentRow = typeof schema.garments.$inferSelect;

async function toGarmentOut(ctx: Ctx, row: GarmentRow): Promise<z.infer<typeof garmentOut>> {
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    color: row.color,
    colorHex: row.colorHex,
    season: row.season,
    material: row.material,
    style: row.style,
    notes: row.notes,
    favorite: row.favorite === 1,
    status: row.status,
    imageUrl: await ctx.blobs.getUrl(row.imageBlobKey),
    createdAt: row.createdAt.toISOString(),
  };
}

const weatherOut = z.object({
  tempC: z.number().nullable(),
  minC: z.number().nullable(),
  maxC: z.number().nullable(),
  precipProb: z.number().nullable(),
  windKmh: z.number().nullable(),
  code: z.number().nullable(),
  label: z.string(),
  date: z.string(),
});

type WeatherData = z.infer<typeof weatherOut>;

const outfitOut = z.object({
  id: z.number(),
  occasion: z.string(),
  title: z.string(),
  rationale: z.string(),
  verdict: z.enum(["liked", "disliked", "worn"]).nullable(),
  createdAt: z.string(),
  weather: weatherOut.nullable(),
  garments: z.array(
    z.object({
      id: z.number(),
      name: z.string().nullable(),
      category: z.enum(CATEGORIES).nullable(),
      imageUrl: z.string(),
    }),
  ),
});

type OutfitRow = typeof schema.outfits.$inferSelect;

async function toOutfitOut(ctx: Ctx, row: OutfitRow): Promise<z.infer<typeof outfitOut>> {
  const db = ctx.db<typeof schema>();
  const ids: number[] = (() => {
    try {
      const parsed: unknown = JSON.parse(row.garmentIds);
      return Array.isArray(parsed) ? parsed.filter((n): n is number => typeof n === "number") : [];
    } catch {
      return [];
    }
  })();
  const all = await db.select().from(schema.garments);
  const byId = new Map(all.map((g) => [g.id, g]));
  const garments = [];
  for (const id of ids) {
    const g = byId.get(id);
    if (g) {
      garments.push({
        id: g.id,
        name: g.name,
        category: g.category,
        imageUrl: await ctx.blobs.getUrl(g.imageBlobKey),
      });
    }
  }
  let weather: WeatherData | null = null;
  if (row.weatherJson) {
    try {
      weather = weatherOut.parse(JSON.parse(row.weatherJson));
    } catch {
      weather = null;
    }
  }
  return {
    id: row.id,
    occasion: row.occasion,
    title: row.title,
    rationale: row.rationale,
    verdict: row.verdict,
    createdAt: row.createdAt.toISOString(),
    weather,
    garments,
  };
}

// ---------------------------------------------------------------------------
// Météo — Open-Meteo, Charleville-Mézières (49.762, 4.726)
// ---------------------------------------------------------------------------

const WMO_LABELS: Record<number, string> = {
  0: "Ciel dégagé",
  1: "Plutôt dégagé",
  2: "Partiellement nuageux",
  3: "Couvert",
  45: "Brouillard",
  48: "Brouillard givrant",
  51: "Bruine légère",
  53: "Bruine",
  55: "Bruine forte",
  56: "Bruine verglaçante",
  57: "Bruine verglaçante",
  61: "Pluie faible",
  63: "Pluie",
  65: "Pluie forte",
  66: "Pluie verglaçante",
  67: "Pluie verglaçante",
  71: "Neige faible",
  73: "Neige",
  75: "Neige forte",
  77: "Grains de neige",
  80: "Averses faibles",
  81: "Averses",
  82: "Averses violentes",
  85: "Averses de neige",
  86: "Averses de neige fortes",
  95: "Orage",
  96: "Orage avec grêle",
  99: "Orage avec grêle",
};

interface OpenMeteoResponse {
  current?: {
    temperature_2m?: number;
    weather_code?: number;
    wind_speed_10m?: number;
  };
  daily?: {
    time?: string[];
    temperature_2m_max?: (number | null)[];
    temperature_2m_min?: (number | null)[];
    precipitation_probability_max?: (number | null)[];
    weather_code?: (number | null)[];
  };
}

async function fetchWeather(): Promise<WeatherData> {
  const url =
    "https://api.open-meteo.com/v1/forecast?latitude=49.762&longitude=4.726" +
    "&current=temperature_2m,weather_code,wind_speed_10m" +
    "&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code" +
    "&timezone=Europe%2FParis&forecast_days=1";
  const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`Open-Meteo a répondu ${res.status}`);
  const data = (await res.json()) as OpenMeteoResponse;
  const code = data.current?.weather_code ?? data.daily?.weather_code?.[0] ?? null;
  return {
    tempC: data.current?.temperature_2m ?? null,
    minC: data.daily?.temperature_2m_min?.[0] ?? null,
    maxC: data.daily?.temperature_2m_max?.[0] ?? null,
    precipProb: data.daily?.precipitation_probability_max?.[0] ?? null,
    windKmh: data.current?.wind_speed_10m ?? null,
    code,
    label: code != null ? (WMO_LABELS[code] ?? "Météo variable") : "Météo variable",
    date: data.daily?.time?.[0] ?? "",
  };
}

const WEATHER_TTL_MS = 60 * 60 * 1000;

async function loadWeather(
  ctx: Ctx,
  force: boolean,
): Promise<{ weather: WeatherData | null; asOf: string | null; error: string | null }> {
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.weatherCache).orderBy(desc(schema.weatherCache.id)).limit(1);
  const cached = rows[0];
  const fresh = cached != null && Date.now() - cached.asOf.getTime() < WEATHER_TTL_MS;
  if (cached && fresh && !force) {
    return { weather: weatherOut.parse(JSON.parse(cached.payload)), asOf: cached.asOf.toISOString(), error: null };
  }
  try {
    const weather = await fetchWeather();
    const now = new Date();
    await db.insert(schema.weatherCache).values({ payload: JSON.stringify(weather), asOf: now });
    // Le cache reste borné : on ne garde que le snapshot le plus récent.
    const all = await db.select().from(schema.weatherCache).orderBy(desc(schema.weatherCache.id));
    for (const extra of all.slice(1)) {
      await db.delete(schema.weatherCache).where(eq(schema.weatherCache.id, extra.id));
    }
    return { weather, asOf: now.toISOString(), error: null };
  } catch (e) {
    const message = e instanceof Error ? e.message : "Météo indisponible";
    if (cached) {
      return { weather: weatherOut.parse(JSON.parse(cached.payload)), asOf: cached.asOf.toISOString(), error: message };
    }
    return { weather: null, asOf: null, error: message };
  }
}

// ---------------------------------------------------------------------------
// Classement automatique d'une photo de vêtement
// ---------------------------------------------------------------------------

const classificationSchema = z.object({
  name: z.string().min(1),
  category: z.enum(CATEGORIES),
  color: z.string().min(1),
  colorHex: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  season: z.enum(SEASONS),
  material: z.string().nullable(),
  style: z.string().min(1),
});

async function classifyPhoto(
  ctx: Ctx,
  dataBase64: string,
  mimeType: "image/jpeg" | "image/png",
): Promise<z.infer<typeof classificationSchema>> {
  return ctx.inference.complete(
    "Tu classes un vêtement à partir de sa photo pour un dressing virtuel. " +
      "Donne un nom court et précis en français (type de pièce + couleur + trait distinctif, ex. « Sweat à capuche noir uni »). " +
      "category : haut (t-shirt, sweat, chemise, pull…), bas (pantalon, jean, short, legging…), veste (manteau, blouson, doudoune…), chaussures, accessoire (ceinture, casquette, sac…). " +
      "color : la couleur dominante en français. colorHex : le code hexadécimal approximatif de cette couleur. " +
      "season : la saison où ce vêtement se porte le plus (toutes s'il se porte toute l'année). " +
      "material : la matière probable si elle est identifiable, sinon null. style : un ou deux mots de style en français (décontracté, sport, habillé, streetwear…).",
    {
      schema: classificationSchema,
      images: [{ dataBase64, mimeType, filename: mimeType === "image/png" ? "vetement.png" : "vetement.jpg" }],
      timeout_secs: 90,
    },
  );
}

async function applyClassification(ctx: Ctx, id: number, dataBase64: string, mimeType: "image/jpeg" | "image/png") {
  const db = ctx.db<typeof schema>();
  const c = await classifyPhoto(ctx, dataBase64, mimeType);
  await db
    .update(schema.garments)
    .set({
      name: c.name,
      category: c.category,
      color: c.color,
      colorHex: c.colorHex,
      season: c.season,
      material: c.material,
      style: c.style,
      status: "classified",
    })
    .where(eq(schema.garments.id, id));
}

// ---------------------------------------------------------------------------
// Profil de style
// ---------------------------------------------------------------------------

const DEFAULT_STYLE_PROFILE =
  "Tenues sombres, esprit YoungLA, hauts de compression, taille XL. Style affirmé, jamais de couleurs criardes.";

async function getStyleProfile(ctx: Ctx): Promise<string> {
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.settings).where(eq(schema.settings.key, "style_profile"));
  return rows[0]?.value ?? DEFAULT_STYLE_PROFILE;
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

export const Actions = {
  listGarments: defineAction({
    description: "Liste tous les vêtements du dressing, plus récents d'abord, avec l'URL de leur photo.",
    request: z.object({}),
    response: z.object({ garments: z.array(garmentOut) }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.garments).orderBy(desc(schema.garments.id));
      const garments = [];
      for (const row of rows) garments.push(await toGarmentOut(ctx, row));
      return { garments };
    },
  }),

  addGarment: defineAction({
    description:
      "Ajoute un vêtement à partir de sa photo (JPEG ou PNG en base64) : la photo est stockée et le vêtement est classé automatiquement (nom, catégorie, couleur, saison, matière, style). En cas d'échec du classement, le vêtement est gardé en attente et classifyError explique pourquoi.",
    request: z.object({
      dataBase64: z.string().min(100).max(12_000_000),
      mimeType: z.string(),
    }),
    response: z.object({
      garment: garmentOut,
      classifyError: z.string().nullable(),
    }),
    async handler(ctx, args) {
      if (args.mimeType !== "image/jpeg" && args.mimeType !== "image/png") {
        throw new Error("Format d'image non pris en charge : envoie un JPEG ou un PNG.");
      }
      const mimeType = args.mimeType;
      const db = ctx.db<typeof schema>();
      const ext = mimeType === "image/png" ? "png" : "jpg";
      const key = `garments/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${ext}`;
      const bytes = Buffer.from(args.dataBase64, "base64");
      await ctx.blobs.put(key, new Uint8Array(bytes), { contentType: mimeType });
      const [inserted] = await db.insert(schema.garments).values({ imageBlobKey: key }).returning();
      if (!inserted) throw new Error("addGarment: insertion sans résultat");
      let classifyError: string | null = null;
      try {
        await applyClassification(ctx, inserted.id, args.dataBase64, mimeType);
      } catch (e) {
        classifyError =
          e instanceof Error ? e.message : "Le classement automatique a échoué ; touche « Réessayer le classement ».";
      }
      const [row] = await db.select().from(schema.garments).where(eq(schema.garments.id, inserted.id));
      if (!row) throw new Error("addGarment: vêtement introuvable après insertion");
      ctx.invalidateQueries();
      return { garment: await toGarmentOut(ctx, row), classifyError };
    },
  }),

  classifyGarment: defineAction({
    description: "Relance le classement automatique d'un vêtement encore en attente, à partir de sa photo stockée.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ garment: garmentOut }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [row] = await db.select().from(schema.garments).where(eq(schema.garments.id, args.id));
      if (!row) throw new Error("Vêtement introuvable.");
      const meta = await ctx.blobs.head(row.imageBlobKey);
      const mimeType = meta?.contentType === "image/png" ? "image/png" : "image/jpeg";
      const url = await ctx.blobs.getUrl(row.imageBlobKey);
      const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
      if (!res.ok) throw new Error("Photo du vêtement illisible, impossible de relancer le classement.");
      const buf = Buffer.from(await res.arrayBuffer());
      await applyClassification(ctx, row.id, buf.toString("base64"), mimeType);
      const [updated] = await db.select().from(schema.garments).where(eq(schema.garments.id, row.id));
      if (!updated) throw new Error("Vêtement introuvable après classement.");
      ctx.invalidateQueries();
      return { garment: await toGarmentOut(ctx, updated) };
    },
  }),

  updateGarment: defineAction({
    description:
      "Corrige les informations d'un vêtement (nom, catégorie, couleur, saison, matière, style, notes, favori). Seuls les champs fournis sont modifiés ; renseigner le classement à la main fait passer le vêtement en « classé ».",
    request: z.object({
      id: z.number().int().positive(),
      name: z.string().trim().min(1).max(120).optional(),
      category: z.enum(CATEGORIES).optional(),
      color: z.string().trim().min(1).max(60).optional(),
      colorHex: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/)
        .optional(),
      season: z.enum(SEASONS).optional(),
      material: z.string().trim().max(80).nullable().optional(),
      style: z.string().trim().max(80).optional(),
      notes: z.string().trim().max(500).nullable().optional(),
      favorite: z.boolean().optional(),
    }),
    response: z.object({ garment: garmentOut }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const { id, ...fields } = args;
      const patch: Partial<GarmentRow> = {};
      if (fields.name !== undefined) patch.name = fields.name;
      if (fields.category !== undefined) patch.category = fields.category;
      if (fields.color !== undefined) patch.color = fields.color;
      if (fields.colorHex !== undefined) patch.colorHex = fields.colorHex;
      if (fields.season !== undefined) patch.season = fields.season;
      if (fields.material !== undefined) patch.material = fields.material;
      if (fields.style !== undefined) patch.style = fields.style;
      if (fields.notes !== undefined) patch.notes = fields.notes;
      if (fields.favorite !== undefined) patch.favorite = fields.favorite ? 1 : 0;
      if (fields.name !== undefined || fields.category !== undefined) patch.status = "classified";
      if (Object.keys(patch).length > 0) {
        await db.update(schema.garments).set(patch).where(eq(schema.garments.id, id));
      }
      const [row] = await db.select().from(schema.garments).where(eq(schema.garments.id, id));
      if (!row) throw new Error("Vêtement introuvable.");
      ctx.invalidateQueries();
      return { garment: await toGarmentOut(ctx, row) };
    },
  }),

  deleteGarment: defineAction({
    description: "Supprime un vêtement du dressing, photo comprise.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const [row] = await db.select().from(schema.garments).where(eq(schema.garments.id, args.id));
      if (row) {
        await db.delete(schema.garments).where(eq(schema.garments.id, args.id));
        await ctx.blobs.delete(row.imageBlobKey).catch(() => undefined);
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  getWeather: defineAction({
    description:
      "Météo du jour à Charleville-Mézières (Open-Meteo) : température actuelle, min/max, risque de pluie, vent. Sert le snapshot en cache et le rafraîchit s'il a plus d'une heure ; en cas d'échec réseau, renvoie le dernier snapshot avec error renseigné.",
    request: z.object({}),
    response: z.object({
      weather: weatherOut.nullable(),
      asOf: z.string().nullable(),
      error: z.string().nullable(),
    }),
    async handler(ctx) {
      return loadWeather(ctx, false);
    },
  }),

  refreshWeather: defineAction({
    description: "Force le rafraîchissement du snapshot météo de Charleville-Mézières (utilisé par l'actualisation quotidienne planifiée).",
    request: z.object({}),
    response: z.object({
      weather: weatherOut.nullable(),
      asOf: z.string().nullable(),
      error: z.string().nullable(),
    }),
    async handler(ctx) {
      const result = await loadWeather(ctx, true);
      if (result.weather) ctx.invalidateQueries();
      return result;
    },
  }),

  suggestOutfit: defineAction({
    description:
      "Le coach compose une tenue pour l'occasion demandée, à partir des vêtements classés du dressing, de la météo du jour, du profil de style et des verdicts passés. La tenue proposée est enregistrée dans l'historique.",
    request: z.object({ occasion: z.string().trim().min(1).max(40) }),
    response: z.object({
      outfit: outfitOut.nullable(),
      error: z.string().nullable(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.garments).orderBy(desc(schema.garments.id));
      const classified = rows.filter((g) => g.status === "classified");
      const hasTop = classified.some((g) => g.category === "haut");
      const hasBottom = classified.some((g) => g.category === "bas");
      if (classified.length < 2 || !hasTop || !hasBottom) {
        return {
          outfit: null,
          error:
            "Il faut au moins un haut et un bas classés dans le dressing pour composer une tenue. Photographie encore quelques vêtements.",
        };
      }
      const { weather } = await loadWeather(ctx, false);
      const profile = await getStyleProfile(ctx);
      const past = await db.select().from(schema.outfits).orderBy(desc(schema.outfits.id)).limit(12);
      const byId = new Map(rows.map((g) => [g.id, g]));
      const historyLines = past
        .filter((o) => o.verdict != null)
        .map((o) => {
          const names = (() => {
            try {
              const ids: unknown = JSON.parse(o.garmentIds);
              return Array.isArray(ids)
                ? ids
                    .map((id) => (typeof id === "number" ? byId.get(id)?.name : undefined))
                    .filter(Boolean)
                    .join(" + ")
                : "";
            } catch {
              return "";
            }
          })();
          const verdictFr =
            o.verdict === "liked" ? "aimée" : o.verdict === "worn" ? "portée" : "refusée";
          return `- Tenue ${verdictFr} (${o.occasion}) : ${o.title}${names ? ` [${names}]` : ""}`;
        });

      const wardrobeLines = classified.map(
        (g) =>
          `#${g.id} — ${g.name ?? "Sans nom"} | catégorie: ${g.category} | couleur: ${g.color ?? "?"} | saison: ${g.season ?? "?"} | matière: ${g.material ?? "?"} | style: ${g.style ?? "?"}${g.favorite === 1 ? " | favori" : ""}`,
      );

      const weatherLine = weather
        ? `Météo du jour à Charleville-Mézières : ${weather.label}, ${weather.tempC != null ? `${Math.round(weather.tempC)} °C maintenant` : "température inconnue"}, min ${weather.minC != null ? Math.round(weather.minC) : "?"} °C / max ${weather.maxC != null ? Math.round(weather.maxC) : "?"} °C, risque de pluie ${weather.precipProb != null ? `${Math.round(weather.precipProb)} %` : "inconnu"}, vent ${weather.windKmh != null ? `${Math.round(weather.windKmh)} km/h` : "inconnu"}.`
        : "Météo du jour indisponible : compose une tenue passe-partout pour la saison en cours.";

      const result = await ctx.inference.complete(
        [
          "Tu es un coach en style personnel. Compose UNE tenue complète et cohérente pour l'occasion demandée, uniquement avec les vêtements du dressing ci-dessous (référence-les par leur numéro #id).",
          `Occasion : ${args.occasion}.`,
          weatherLine,
          `Profil de style de la personne : ${profile}`,
          "Dressing disponible :",
          ...wardrobeLines,
          historyLines.length
            ? "Historique des verdicts (apprends-en : évite de reproposer les tenues refusées, inspire-toi de celles aimées ou portées) :\n" + historyLines.join("\n")
            : "Aucun verdict passé pour l'instant.",
          "Règles : au moins un haut et un bas ; ajoute des chaussures si le dressing en a ; ajoute une veste si la météo l'exige (froid, pluie, vent). Adapte les couches à la température. title : un nom court et percutant pour la tenue, en français. rationale : 2 à 3 phrases en français qui expliquent le choix (météo, occasion, harmonie des couleurs), en tutoyant la personne.",
        ].join("\n"),
        {
          schema: z.object({
            title: z.string().min(1),
            garmentIds: z.array(z.number().int().positive()).min(2),
            rationale: z.string().min(1),
          }),
          timeout_secs: 90,
        },
      );

      const validIds = result.garmentIds.filter((id) => {
        const g = byId.get(id);
        return g != null && g.status === "classified";
      });
      const uniqueIds = [...new Set(validIds)];
      if (uniqueIds.length < 2) {
        return { outfit: null, error: "Le coach n'a pas réussi à composer une tenue avec ce dressing. Réessaie." };
      }
      const [inserted] = await db
        .insert(schema.outfits)
        .values({
          garmentIds: JSON.stringify(uniqueIds),
          occasion: args.occasion,
          title: result.title,
          rationale: result.rationale,
          weatherJson: weather ? JSON.stringify(weather) : null,
        })
        .returning();
      if (!inserted) throw new Error("suggestOutfit: insertion sans résultat");
      ctx.invalidateQueries();
      return { outfit: await toOutfitOut(ctx, inserted), error: null };
    },
  }),

  rateOutfit: defineAction({
    description: "Enregistre le verdict de l'utilisateur sur une tenue proposée (aimée, refusée, portée) ; le coach s'en sert pour affiner ses prochaines propositions.",
    request: z.object({
      id: z.number().int().positive(),
      verdict: z.enum(["liked", "disliked", "worn"]).nullable(),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      await db.update(schema.outfits).set({ verdict: args.verdict }).where(eq(schema.outfits.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  listOutfits: defineAction({
    description: "Liste les tenues récemment proposées par le coach, avec leurs vêtements et le verdict enregistré.",
    request: z.object({ limit: z.number().int().positive().max(30).default(10) }),
    response: z.object({ outfits: z.array(outfitOut) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.outfits).orderBy(desc(schema.outfits.id)).limit(args.limit);
      const outfits = [];
      for (const row of rows) outfits.push(await toOutfitOut(ctx, row));
      return { outfits };
    },
  }),

  getProfile: defineAction({
    description: "Lit le profil de style que le coach utilise pour composer les tenues.",
    request: z.object({}),
    response: z.object({ styleProfile: z.string() }),
    async handler(ctx) {
      return { styleProfile: await getStyleProfile(ctx) };
    },
  }),

  updateProfile: defineAction({
    description: "Met à jour le profil de style (texte libre) utilisé par le coach.",
    request: z.object({ styleProfile: z.string().trim().min(1).max(600) }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      await db
        .insert(schema.settings)
        .values({ key: "style_profile", value: args.styleProfile })
        .onConflictDoUpdate({ target: schema.settings.key, set: { value: args.styleProfile } });
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),
} satisfies ActionsModule;
