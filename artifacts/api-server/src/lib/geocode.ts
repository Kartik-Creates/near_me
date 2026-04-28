import { db, geocodeCacheTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { logger } from "./logger";

export interface GeocodeResult {
  latitude: number;
  longitude: number;
}

const NOMINATIM_URL = "https://nominatim.openstreetmap.org/search";
const USER_AGENT = "tech-events-hub/1.0 (events aggregator)";
const REQUEST_DELAY_MS = 1100;

let lastRequestAt = 0;

async function throttle(): Promise<void> {
  const now = Date.now();
  const wait = lastRequestAt + REQUEST_DELAY_MS - now;
  if (wait > 0) {
    await new Promise((r) => setTimeout(r, wait));
  }
  lastRequestAt = Date.now();
}

function normalizeLocation(location: string): string {
  return location.trim().replace(/\s+/g, " ");
}

async function readCache(
  location: string,
): Promise<GeocodeResult | null | undefined> {
  const [row] = await db
    .select()
    .from(geocodeCacheTable)
    .where(eq(geocodeCacheTable.location, location))
    .limit(1);
  if (!row) return undefined;
  if (row.latitude == null || row.longitude == null) return null;
  return { latitude: row.latitude, longitude: row.longitude };
}

async function writeCache(
  location: string,
  result: GeocodeResult | null,
): Promise<void> {
  await db
    .insert(geocodeCacheTable)
    .values({
      location,
      latitude: result?.latitude ?? null,
      longitude: result?.longitude ?? null,
    })
    .onConflictDoNothing({ target: geocodeCacheTable.location });
}

async function fetchNominatim(
  location: string,
): Promise<GeocodeResult | null> {
  await throttle();
  const url = `${NOMINATIM_URL}?q=${encodeURIComponent(location)}&format=json&limit=1`;
  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "application/json",
      },
    });
    if (!res.ok) {
      logger.warn(
        { status: res.status, location },
        "Nominatim returned non-OK status",
      );
      return null;
    }
    const data = (await res.json()) as Array<{ lat: string; lon: string }>;
    const first = data[0];
    if (!first) return null;
    const lat = Number(first.lat);
    const lon = Number(first.lon);
    if (Number.isNaN(lat) || Number.isNaN(lon)) return null;
    return { latitude: lat, longitude: lon };
  } catch (err) {
    logger.warn({ err, location }, "Nominatim request failed");
    return null;
  }
}

export async function geocodeLocation(
  rawLocation: string | null | undefined,
): Promise<GeocodeResult | null> {
  if (!rawLocation) return null;
  const location = normalizeLocation(rawLocation);
  if (!location) return null;

  const cached = await readCache(location);
  if (cached !== undefined) {
    return cached;
  }

  const result = await fetchNominatim(location);
  await writeCache(location, result);
  return result;
}
