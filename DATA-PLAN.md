# Data Plan

## Context provenance
- `je fais juste une photo de mon vêtement il classe tout tout seul` (verbatim user request; drives the whole design: photo-first, zero manual entry, automatic classification)
- `un dressing virtuel où je peux numériser toutes mes fringues pour avoir un coach personnalisé en style` (verbatim user request; wardrobe + style coach are the two core surfaces)
- Assistant proposal accepted by the current request: wardrobe grid with category/color/season, outfit suggestions driven by the day's weather in Charleville-Mézières and the occasion, coach that learns from the user's verdicts; style defaults: tenues sombres, YoungLA, hauts de compression, taille XL (from user memory; shipped as an editable style-profile text, never locked in)
- No garments exist yet: the wardrobe starts empty by design; the user photographs his own clothes. No seed/demo rows.

## Tested sources
### ctx.inference.complete with image input (garment auto-classification)
**Used by**: addGarment, classifyGarment (retry)
**Test command**: `bun /opt/muse/assets/spaces/ts-runtime/dist/probe-ctx.js < /tmp/probe-classify3.ts` — snippet passes a JPEG photo (base64) of a black hoodie with a zod schema {name, category enum, color, season enum, material, style}
**Sample output**: `{"name":"Sweat à capuche noir uni","category":"haut","color":"noir","season":"automne","material":"molleton de coton","style":"décontracté"}` — correct on every field
**Processing**: client downscales the photo to JPEG (max 1280px) and sends base64; the action stores the bytes in ctx.blobs, runs inference, and inserts the garment row with the returned fields. If inference fails, the photo is still saved with status `pending` and a one-tap retry (classifyGarment); nothing is invented.

### Open-Meteo forecast API (weather for the coach)
**Used by**: getWeather, refreshWeather
**Test command**: `curl -s 'https://api.open-meteo.com/v1/forecast?latitude=49.762&longitude=4.726&current=temperature_2m,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code&timezone=Europe%2FParis&forecast_days=3'`
**Sample output**: current 4.3 °C, weather_code 0; daily max/min [8.9/3.3, 5.2/1.5, 8.9/3.6], precipitation probability [93, 56, 100] — real data for Charleville-Mézières (49.762, 4.726)
**Processing**: plain fetch() from the server action; WMO weather codes mapped to French labels; snapshot cached in ctx.db with as_of; getWeather serves the cache and refreshes when older than 1 h; the daily cron calls refreshWeather. On fetch failure the stale cache is served labeled with its as_of, or an honest error state if no cache exists.

## Rejected approaches
- **Tried**: `ctx.tool.weather("Charleville-Mézières, France")` via probe-ctx
  **Why rejected**: returned location "Unknown", temperature null, empty forecast — unusable for this town. Open-Meteo (above) returns complete data for the exact coordinates.
- **Tried**: manual entry form as the primary add path
  **Why rejected**: contradicts the explicit request (photo only, everything classified automatically). Fields stay editable afterwards for corrections, but entry is never required.

## Long-term data behavior
- **Refresh policy**: weather snapshot refreshed on open when stale (> 1 h) and daily at ~06:30 Europe/Paris by the artifact's cron (refreshWeather action). Garments change only through user actions.
- **Growth**: garments and outfit history grow one row per user action; weather cache is a single overwritten snapshot row (bounded).
- **Ordering**: wardrobe newest first, filterable by category/season/color/favorite; outfit history newest first.
- **Time semantics**: weather as_of and garment created_at are instants rendered viewer-local (Europe/Paris); outfit suggestions record the weather snapshot they were based on.
