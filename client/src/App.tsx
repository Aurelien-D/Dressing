import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
Camera,
Check,
Cloud,
CloudDrizzle,
CloudFog,
CloudLightning,
CloudRain,
CloudSnow,
CloudSun,
Heart,
Loader2,
RefreshCw,
Shirt,
Sparkles,
Sun,
ThumbsDown,
Trash2,
X,
} from "lucide-react";
import { SafeAreaTopScrim, setFailureNoticeText } from "@hatch/space-sdk/client";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";

setFailureNoticeText(() => "L'opération a échoué. Vérifie ta connexion et réessaie.");

const FIELDS = actionFields<typeof Actions>();

type Garment = ApiResponse<typeof api, "listGarments">["garments"][number];
type Outfit = ApiResponse<typeof api, "listOutfits">["outfits"][number];
type Weather = NonNullable<ApiResponse<typeof api, "getWeather">["weather"]>;

const CATEGORY_LABELS: Record<string, string> = {
  haut: "Hauts",
  bas: "Bas",
  veste: "Vestes",
  chaussures: "Chaussures",
  accessoire: "Accessoires",
};
const CATEGORY_SINGULAR: Record<string, string> = {
  haut: "Haut",
  bas: "Bas",
  veste: "Veste",
  chaussures: "Chaussures",
  accessoire: "Accessoire",
};
const SEASON_LABELS: Record<string, string> = {
  printemps: "Printemps",
  ete: "Été",
  automne: "Automne",
  hiver: "Hiver",
  toutes: "Toutes saisons",
};
const OCCASIONS = ["Quotidien", "Travail", "Sport", "Sortie"];

function weatherIcon(code: number | null) {
  const cls = "h-5 w-5 shrink-0";
  if (code == null) return <Cloud className={cls} aria-hidden />;
  if (code === 0) return <Sun className={cls} aria-hidden />;
  if (code === 1 || code === 2) return <CloudSun className={cls} aria-hidden />;
  if (code === 3) return <Cloud className={cls} aria-hidden />;
  if (code === 45 || code === 48) return <CloudFog className={cls} aria-hidden />;
  if (code >= 51 && code <= 57) return <CloudDrizzle className={cls} aria-hidden />;
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return <CloudSnow className={cls} aria-hidden />;
  if (code >= 95) return <CloudLightning className={cls} aria-hidden />;
  return <CloudRain className={cls} aria-hidden />;
}

async function fileToJpegBase64(file: File): Promise<{ dataBase64: string; mimeType: string }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Image illisible"));
      el.src = url;
    });
    const max = 1280;
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx2d = canvas.getContext("2d");
    if (!ctx2d) throw new Error("Canvas indisponible");
    ctx2d.drawImage(img, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
    return { dataBase64: dataUrl.split(",")[1] ?? "", mimeType: "image/jpeg" };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function App() {
  const queryClient = useQueryClient();
  const invalidateAll = () => queryClient.invalidateQueries();

  const garmentsQ = useQuery({ queryKey: ["garments"], queryFn: () => api.listGarments({}) });
  const weatherQ = useQuery({ queryKey: ["weather"], queryFn: () => api.getWeather({}) });
  const outfitsQ = useQuery({ queryKey: ["outfits"], queryFn: () => api.listOutfits({ limit: 10 }) });
  const profileQ = useQuery({ queryKey: ["profile"], queryFn: () => api.getProfile({}) });

  const garments = garmentsQ.data?.garments ?? [];
  const outfits = outfitsQ.data?.outfits ?? [];
  const classifiedCount = garments.filter((g) => g.status === "classified").length;

  const [occasion, setOccasion] = useState("Quotidien");
  const [currentOutfitId, setCurrentOutfitId] = useState<number | null>(null);
  const [coachError, setCoachError] = useState("");
  const [addNotice, setAddNotice] = useState("");
  const [filter, setFilter] = useState<string>("tous");
  const [selected, setSelected] = useState<Garment | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const currentOutfit =
    outfits.find((o) => o.id === currentOutfitId) ?? outfits[0] ?? null;

  const addGarment = useMutation({
    mutationFn: async (file: File) => {
      const payload = await fileToJpegBase64(file);
      return api.addGarment(payload);
    },
    onSuccess: ({ garment, classifyError }) => {
      setAddNotice(
        classifyError
          ? "Photo ajoutée, mais le classement automatique a échoué. Tu pourras réessayer depuis la fiche du vêtement."
          : `« ${garment.name ?? "Vêtement"} » ajouté et classé tout seul dans ton dressing.`,
      );
    },
    onError: () => setAddNotice("L'ajout a échoué. Réessaie avec une autre photo."),
    onSettled: invalidateAll,
  });

  const suggest = useMutation({
    mutationFn: (occ: string) => api.suggestOutfit({ occasion: occ }),
    onSuccess: (res) => {
      if (res.outfit) {
        setCurrentOutfitId(res.outfit.id);
        setCoachError("");
      } else {
        setCoachError(res.error ?? "Le coach n'a pas pu composer de tenue.");
      }
    },
    onError: () => setCoachError("Le coach n'a pas répondu. Réessaie dans un instant."),
    onSettled: invalidateAll,
  });

  const rate = useMutation({
    mutationFn: (args: { id: number; verdict: "liked" | "disliked" | "worn" | null }) => api.rateOutfit(args),
    onError: () => {},
    onSettled: invalidateAll,
  });

  const refreshWeather = useMutation({
    mutationFn: () => api.refreshWeather({}),
    onError: () => {},
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["weather"] }),
  });

  const weather = weatherQ.data?.weather ?? null;

  const filtered = garments.filter((g) => {
    if (filter === "tous") return true;
    if (filter === "favoris") return g.favorite;
    return g.category === filter;
  });

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />

      <main className="mx-auto w-full max-w-3xl px-4 pb-32">
        {/* ---------- Coach ---------- */}
        <section aria-label="Coach style" className="pt-5">
          <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-display text-2xl font-semibold uppercase leading-tight">
                  Que porter aujourd'hui ?
                </p>
                <p className="mt-1 text-sm text-[var(--dim)]">Charleville-Mézières</p>
              </div>
              <button
                type="button"
                aria-label="Rafraîchir la météo"
                onClick={() => refreshWeather.mutate()}
                disabled={refreshWeather.isPending}
                className="rounded-full border border-[var(--border)] p-2 text-[var(--dim)] disabled:opacity-50"
              >
                <RefreshCw className={`h-4 w-4 ${refreshWeather.isPending ? "animate-spin" : ""}`} aria-hidden />
              </button>
            </div>

            {weather ? (
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                <span className="flex items-center gap-2 font-medium">
                  {weatherIcon(weather.code)}
                  {weather.label}
                  {weather.tempC != null && <span className="font-display text-xl">{Math.round(weather.tempC)} °C</span>}
                </span>
                {weather.minC != null && weather.maxC != null && (
                  <span className="text-[var(--dim)]">
                    {Math.round(weather.minC)} ° / {Math.round(weather.maxC)} °
                  </span>
                )}
                {weather.precipProb != null && (
                  <span className="text-[var(--dim)]">Pluie {Math.round(weather.precipProb)} %</span>
                )}
                {weather.windKmh != null && <span className="text-[var(--dim)]">Vent {Math.round(weather.windKmh)} km/h</span>}
              </div>
            ) : (
              <p className="mt-3 text-sm text-[var(--dim)]">
                {weatherQ.isPending ? "Chargement de la météo…" : "Météo indisponible pour le moment."}
              </p>
            )}
            {weatherQ.data?.asOf && (
              <p className="mt-1 text-xs text-[var(--dim)]">
                Relevé du {new Date(weatherQ.data.asOf).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                {weatherQ.data.error ? " · actualisation impossible, dernier relevé conservé" : ""}
              </p>
            )}

            <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Occasion">
              {OCCASIONS.map((occ) => (
                <button
                  key={occ}
                  type="button"
                  onClick={() => setOccasion(occ)}
                  aria-pressed={occasion === occ}
                  className={`rounded-full px-4 py-1 text-sm font-medium ${
                    occasion === occ
                      ? "bg-[var(--accent)] text-[var(--on-accent)]"
                      : "border border-[var(--border)] text-[var(--dim)]"
                  }`}
                >
                  {occ}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => suggest.mutate(occasion)}
              disabled={suggest.isPending}
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-[var(--radius)] bg-[var(--accent)] px-4 py-3 font-display text-lg font-medium uppercase text-[var(--on-accent)] disabled:opacity-60"
            >
              {suggest.isPending ? (
                <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
              ) : (
                <Sparkles className="h-5 w-5" aria-hidden />
              )}
              {suggest.isPending ? "Le coach compose…" : "Composer ma tenue"}
            </button>
            {coachError && (
              <p role="alert" className="mt-3 text-sm text-[var(--accent)]">
                {coachError}
              </p>
            )}

            {currentOutfit && (
              <OutfitCard
                outfit={currentOutfit}
                onRate={(verdict) =>
                  rate.mutate({ id: currentOutfit.id, verdict: currentOutfit.verdict === verdict ? null : verdict })
                }
              />
            )}
            {!currentOutfit && !coachError && classifiedCount >= 2 && (
              <p className="mt-3 text-sm text-[var(--dim)]">
                Choisis une occasion, le coach pioche dans ton dressing selon la météo du jour.
              </p>
            )}
            {classifiedCount < 2 && garments.length > 0 && (
              <p className="mt-3 text-sm text-[var(--dim)]">
                Encore {2 - classifiedCount} vêtement{2 - classifiedCount > 1 ? "s" : ""} classé{2 - classifiedCount > 1 ? "s" : ""} (au moins un haut et un bas) et le coach pourra composer ta première tenue.
              </p>
            )}
          </div>
        </section>

        {/* ---------- Ajout photo ---------- */}
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          aria-label="Photographier un vêtement"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) {
              setAddNotice("");
              addGarment.mutate(file);
            }
          }}
        />
        {addNotice && (
          <p role="status" className="mt-3 px-1 text-sm text-[var(--dim)]">
            {addNotice}
          </p>
        )}

        {/* ---------- Dressing ---------- */}
        <section aria-label="Mon dressing" className="mt-8">
          <div className="flex items-baseline justify-between gap-3 px-1">
            <h2 className="font-display text-xl font-semibold uppercase">Mon dressing</h2>
            <p className="text-sm text-[var(--dim)]">
              {garments.length} pièce{garments.length > 1 ? "s" : ""}
            </p>
          </div>

          <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Filtrer le dressing">
            {["tous", "haut", "bas", "veste", "chaussures", "accessoire", "favoris"].map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                aria-pressed={filter === f}
                className={`shrink-0 rounded-full px-3 py-1 text-sm font-medium ${
                  filter === f
                    ? "bg-[var(--text)] text-[var(--bg)]"
                    : "border border-[var(--border)] text-[var(--dim)]"
                }`}
              >
                {f === "tous" ? "Tout" : f === "favoris" ? "Favoris" : CATEGORY_LABELS[f]}
              </button>
            ))}
          </div>

          {garmentsQ.isPending ? (
            <p className="mt-6 px-1 text-sm text-[var(--dim)]">Chargement du dressing…</p>
          ) : garments.length === 0 ? (
            <div className="mt-4 rounded-[var(--radius)] border border-dashed border-[var(--border)] p-6 text-center">
              <Shirt className="mx-auto h-8 w-8 text-[var(--dim)]" aria-hidden />
              <p className="mt-3 font-display text-lg font-medium uppercase">Ton dressing est vide</p>
              <p className="mx-auto mt-1 max-w-sm text-sm text-[var(--dim)]">
                Pose un vêtement à plat, prends-le en photo : il se classe tout seul (catégorie, couleur, saison, matière). Aucune saisie.
              </p>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="mt-4 inline-flex items-center gap-2 rounded-[var(--radius)] bg-[var(--accent)] px-5 py-2 font-display text-base font-medium uppercase text-[var(--on-accent)]"
              >
                <Camera className="h-5 w-5" aria-hidden />
                Photographier un vêtement
              </button>
            </div>
          ) : filtered.length === 0 ? (
            <p className="mt-6 px-1 text-sm text-[var(--dim)]">Aucun vêtement dans cette catégorie pour l'instant.</p>
          ) : (
            <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
              {filtered.map((g) => (
                <li key={g.id}>
                  <GarmentCard garment={g} onSelect={() => setSelected(g)} />
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* ---------- Historique des tenues ---------- */}
        {outfits.length > 1 && (
          <section aria-label="Tenues précédentes" className="mt-8">
            <h2 className="px-1 font-display text-xl font-semibold uppercase">Tenues précédentes</h2>
            <ul className="mt-3 space-y-2">
              {outfits
                .filter((o) => o.id !== currentOutfit?.id)
                .map((o) => (
                  <li key={o.id}>
                    <button
                      type="button"
                      onClick={() => setCurrentOutfitId(o.id)}
                      className="flex w-full items-center gap-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3 text-left"
                    >
                      <span className="flex -space-x-3">
                        {o.garments.slice(0, 3).map((g) => (
                          <img
                            key={g.id}
                            src={g.imageUrl}
                            alt=""
                            className="h-11 w-11 rounded-full border-2 border-[var(--surface)] object-cover"
                          />
                        ))}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{o.title}</span>
                        <span className="block text-xs text-[var(--dim)]">
                          {o.occasion} · {new Date(o.createdAt).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })}
                          {o.verdict === "liked" ? " · aimée" : o.verdict === "worn" ? " · portée" : o.verdict === "disliked" ? " · refusée" : ""}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
            </ul>
          </section>
        )}

        {/* ---------- Profil de style ---------- */}
        <section aria-label="Mon style" className="mt-8">
          <details className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
            <summary className="cursor-pointer font-display text-lg font-medium uppercase">Mon style</summary>
            <ProfileEditor initial={profileQ.data?.styleProfile ?? ""} ready={profileQ.isSuccess} />
          </details>
        </section>
      </main>

      {/* Bouton photo flottant */}
      {garments.length > 0 && (
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={addGarment.isPending}
          className="fixed bottom-safe-offset-4 right-4 z-40 flex items-center gap-2 rounded-full bg-[var(--accent)] px-5 py-3 font-display text-base font-medium uppercase text-[var(--on-accent)] shadow-lg shadow-black/50 disabled:opacity-60"
        >
          {addGarment.isPending ? (
            <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
          ) : (
            <Camera className="h-5 w-5" aria-hidden />
          )}
          {addGarment.isPending ? "Classement…" : "Photo"}
        </button>
      )}

      {selected && (
        <GarmentEditor
          key={selected.id}
          garment={garments.find((g) => g.id === selected.id) ?? selected}
          onClose={() => setSelected(null)}
        />
      )}
    </div>
  );
}

function OutfitCard({
  outfit,
  onRate,
}: {
  outfit: Outfit;
  onRate: (verdict: "liked" | "disliked" | "worn") => void;
}) {
  return (
    <article className="mt-5 border-t border-[var(--border)] pt-4" aria-label={`Tenue proposée : ${outfit.title}`}>
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="font-display text-xl font-semibold uppercase leading-tight">{outfit.title}</h3>
        <p className="shrink-0 text-xs text-[var(--dim)]">
          {outfit.occasion} · {new Date(outfit.createdAt).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })}
        </p>
      </div>
      {outfit.weather && (
        <p className="mt-1 text-xs text-[var(--dim)]">
          Composée pour : {outfit.weather.label}
          {outfit.weather.tempC != null ? `, ${Math.round(outfit.weather.tempC)} °C` : ""}
          {outfit.weather.precipProb != null ? `, pluie ${Math.round(outfit.weather.precipProb)} %` : ""}
        </p>
      )}
      <ul className="mt-3 flex gap-3 overflow-x-auto pb-1">
        {outfit.garments.map((g) => (
          <li key={g.id} className="w-24 shrink-0">
            <img src={g.imageUrl} alt={g.name ?? "Vêtement"} className="h-24 w-24 rounded-[var(--radius)] object-cover" />
            <p className="mt-1 truncate text-xs font-medium">{g.name ?? "Sans nom"}</p>
            <p className="text-xs text-[var(--dim)]">{g.category ? CATEGORY_SINGULAR[g.category] : ""}</p>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-sm leading-relaxed">{outfit.rationale}</p>
      <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Ton avis sur cette tenue">
        <VerdictButton
          active={outfit.verdict === "liked"}
          onClick={() => onRate("liked")}
          icon={<Heart className="h-4 w-4" aria-hidden />}
          label="J'aime"
        />
        <VerdictButton
          active={outfit.verdict === "worn"}
          onClick={() => onRate("worn")}
          icon={<Check className="h-4 w-4" aria-hidden />}
          label="Portée"
        />
        <VerdictButton
          active={outfit.verdict === "disliked"}
          onClick={() => onRate("disliked")}
          icon={<ThumbsDown className="h-4 w-4" aria-hidden />}
          label="Pas pour moi"
        />
      </div>
      <p className="mt-2 text-xs text-[var(--dim)]">Ton verdict apprend au coach ce qui te plaît.</p>
    </article>
  );
}

function VerdictButton({
  active,
  onClick,
  icon,
  label,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`flex items-center gap-2 rounded-full px-4 py-1 text-sm font-medium ${
        active ? "bg-[var(--accent)] text-[var(--on-accent)]" : "border border-[var(--border)] text-[var(--dim)]"
      }`}
    >
      {icon}
      {label}
    </button>
  );
}

function GarmentCard({ garment, onSelect }: { garment: Garment; onSelect: () => void }) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className="block w-full overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] text-left"
      aria-label={garment.name ? `Voir ${garment.name}` : "Voir le vêtement en attente de classement"}
    >
      <span className="relative block">
        <img
          src={garment.imageUrl}
          alt={garment.name ?? "Photo du vêtement"}
          className="aspect-square w-full object-cover"
          loading="lazy"
        />
        {garment.favorite && (
          <Heart className="absolute right-2 top-2 h-5 w-5 fill-[var(--accent)] text-[var(--accent)]" aria-label="Favori" />
        )}
        {garment.status === "pending" && (
          <span className="absolute inset-x-0 bottom-0 bg-black/70 px-2 py-1 text-center text-xs font-medium text-white">
            En attente de classement
          </span>
        )}
      </span>
      <span className="block p-2.5">
        <span className="block truncate text-sm font-medium">{garment.name ?? "Vêtement à classer"}</span>
        <span className="mt-0.5 flex items-center gap-1.5 text-xs text-[var(--dim)]">
          {garment.colorHex && (
            <span
              className="inline-block h-3 w-3 shrink-0 rounded-full border border-white/20"
              style={{ backgroundColor: garment.colorHex }}
              aria-hidden
            />
          )}
          <span className="truncate">
            {[garment.color, garment.season ? SEASON_LABELS[garment.season] : null].filter(Boolean).join(" · ")}
          </span>
        </span>
      </span>
    </button>
  );
}

function ProfileEditor({ initial, ready }: { initial: string; ready: boolean }) {
  const queryClient = useQueryClient();
  const [text, setText] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const value = text ?? initial;
  const save = useMutation({
    mutationFn: (v: string) => api.updateProfile({ styleProfile: v }),
    onSuccess: () => {
      setSaved(true);
      queryClient.invalidateQueries({ queryKey: ["profile"] });
    },
    onError: () => {},
  });
  return (
    <div className="mt-3">
      <label htmlFor="style-profile" className="text-sm text-[var(--dim)]">
        Ce que le coach doit savoir sur ton style : couleurs, marques, coupes, ce que tu refuses.
      </label>
      <textarea
        id="style-profile"
        {...FIELDS.updateProfile.styleProfile}
        value={value}
        disabled={!ready}
        onChange={(e) => {
          setText(e.target.value);
          setSaved(false);
        }}
        rows={3}
        className="mt-2 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] p-3 text-sm"
      />
      <div className="mt-2 flex items-center gap-3">
        <button
          type="button"
          disabled={save.isPending || !value.trim()}
          onClick={() => save.mutate(value.trim())}
          className="rounded-full bg-[var(--accent)] px-4 py-1 text-sm font-medium text-[var(--on-accent)] disabled:opacity-50"
        >
          {save.isPending ? "Enregistrement…" : "Enregistrer"}
        </button>
        {saved && (
          <p role="status" className="text-sm text-[var(--dim)]">
            Profil mis à jour.
          </p>
        )}
      </div>
    </div>
  );
}

function GarmentEditor({ garment, onClose }: { garment: Garment; onClose: () => void }) {
  const queryClient = useQueryClient();
  const invalidate = () => queryClient.invalidateQueries();
  const [name, setName] = useState(garment.name ?? "");
  const [category, setCategory] = useState(garment.category ?? "haut");
  const [color, setColor] = useState(garment.color ?? "");
  const [colorHex, setColorHex] = useState(garment.colorHex ?? "#333333");
  const [season, setSeason] = useState(garment.season ?? "toutes");
  const [material, setMaterial] = useState(garment.material ?? "");
  const [style, setStyle] = useState(garment.style ?? "");
  const [notes, setNotes] = useState(garment.notes ?? "");
  const [favorite, setFavorite] = useState(garment.favorite);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [saveError, setSaveError] = useState("");

  const update = useMutation({
    mutationFn: () =>
      api.updateGarment({
        id: garment.id,
        name: name.trim() || undefined,
        category,
        color: color.trim() || undefined,
        colorHex,
        season,
        material: material.trim() ? material.trim() : null,
        style: style.trim() || undefined,
        notes: notes.trim() ? notes.trim() : null,
        favorite,
      }),
    onSuccess: () => onClose(),
    onError: () => setSaveError("L'enregistrement a échoué. Réessaie."),
    onSettled: invalidate,
  });

  const reclassify = useMutation({
    mutationFn: () => api.classifyGarment({ id: garment.id }),
    onSuccess: () => onClose(),
    onError: () => setSaveError("Le classement automatique a encore échoué. Tu peux remplir la fiche à la main ci-dessous."),
    onSettled: invalidate,
  });

  const remove = useMutation({
    mutationFn: () => api.deleteGarment({ id: garment.id }),
    onSuccess: () => onClose(),
    onError: () => setSaveError("La suppression a échoué. Réessaie."),
    onSettled: invalidate,
  });

  const inputCls =
    "w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm";
  const labelCls = "block text-xs font-medium uppercase tracking-wide text-[var(--dim)]";

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center" role="dialog" aria-modal="true" aria-label="Fiche du vêtement">
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-[var(--surface)] p-4 pb-safe sm:rounded-2xl">
        <div className="flex items-start justify-between gap-3">
          <h3 className="font-display text-xl font-semibold uppercase leading-tight">
            {garment.status === "pending" ? "Vêtement à classer" : (garment.name ?? "Vêtement")}
          </h3>
          <button type="button" onClick={onClose} aria-label="Fermer la fiche" className="rounded-full border border-[var(--border)] p-2">
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>

        <img src={garment.imageUrl} alt={garment.name ?? "Photo du vêtement"} className="mt-3 max-h-64 w-full rounded-[var(--radius)] object-cover" />

        {garment.status === "pending" && (
          <button
            type="button"
            onClick={() => reclassify.mutate()}
            disabled={reclassify.isPending}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2 font-display text-base font-medium uppercase text-[var(--on-accent)] disabled:opacity-60"
          >
            {reclassify.isPending ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <Sparkles className="h-5 w-5" aria-hidden />}
            {reclassify.isPending ? "Classement en cours…" : "Réessayer le classement automatique"}
          </button>
        )}

        <div className="mt-4 grid grid-cols-2 gap-3">
          <div className="col-span-2">
            <label htmlFor="g-name" className={labelCls}>Nom</label>
            <input id="g-name" {...FIELDS.updateGarment.name} value={name} onChange={(e) => setName(e.target.value)} className={inputCls} />
          </div>
          <div>
            <label htmlFor="g-category" className={labelCls}>Catégorie</label>
            <select id="g-category" value={category} onChange={(e) => setCategory(e.target.value as Garment["category"] & string)} className={inputCls}>
              {Object.entries(CATEGORY_SINGULAR).map(([v, l]) => (
                <option key={v} value={v}>{l}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="g-season" className={labelCls}>Saison</label>
            <select id="g-season" value={season} onChange={(e) => setSeason(e.target.value as Garment["season"] & string)} className={inputCls}>
              {Object.entries(SEASON_LABELS).map(([v, l]) => (
                <option key={v} value={v}>{l}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="g-color" className={labelCls}>Couleur</label>
            <div className="flex gap-2">
              <input id="g-color" {...FIELDS.updateGarment.color} value={color} onChange={(e) => setColor(e.target.value)} className={inputCls} />
              <input
                type="color"
                aria-label="Teinte approximative"
                value={colorHex}
                onChange={(e) => setColorHex(e.target.value)}
                className="h-10 w-12 shrink-0 cursor-pointer rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] p-1"
              />
            </div>
          </div>
          <div>
            <label htmlFor="g-material" className={labelCls}>Matière</label>
            <input id="g-material" {...FIELDS.updateGarment.material} value={material} onChange={(e) => setMaterial(e.target.value)} className={inputCls} />
          </div>
          <div className="col-span-2">
            <label htmlFor="g-style" className={labelCls}>Style</label>
            <input id="g-style" {...FIELDS.updateGarment.style} value={style} onChange={(e) => setStyle(e.target.value)} className={inputCls} />
          </div>
          <div className="col-span-2">
            <label htmlFor="g-notes" className={labelCls}>Notes</label>
            <textarea id="g-notes" {...FIELDS.updateGarment.notes} value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className={inputCls} />
          </div>
        </div>

        <label className="mt-3 flex min-h-9 cursor-pointer items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={favorite}
            onChange={(e) => setFavorite(e.target.checked)}
            className="h-5 w-5 accent-[var(--accent)]"
          />
          Pièce favorite (le coach la privilégie)
        </label>

        {saveError && (
          <p role="alert" className="mt-2 text-sm text-[var(--accent)]">
            {saveError}
          </p>
        )}

        <div className="mt-4 flex items-center gap-2">
          <button
            type="button"
            onClick={() => update.mutate()}
            disabled={update.isPending}
            className="flex-1 rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2 font-display text-base font-medium uppercase text-[var(--on-accent)] disabled:opacity-60"
          >
            {update.isPending ? "Enregistrement…" : "Enregistrer"}
          </button>
          {confirmDelete ? (
            <button
              type="button"
              onClick={() => remove.mutate()}
              disabled={remove.isPending}
              className="flex items-center gap-1 rounded-[var(--radius)] border border-red-500/60 px-3 py-2 text-sm font-medium text-red-400 disabled:opacity-60"
            >
              <Trash2 className="h-4 w-4" aria-hidden />
              Confirmer
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              aria-label="Supprimer ce vêtement"
              className="rounded-[var(--radius)] border border-[var(--border)] px-3 py-2 text-[var(--dim)]"
            >
              <Trash2 className="h-4 w-4" aria-hidden />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
