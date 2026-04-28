import { Router, type IRouter } from "express";
import { db, eventsTable, type InsertEvent } from "@workspace/db";
import { and, asc, desc, eq, ilike, isNotNull, or, sql } from "drizzle-orm";
import {
  CreateEventBody,
  GetEventParams,
  GetEventResponse,
  ListEventsQueryParams,
  ListEventsResponse,
} from "@workspace/api-zod";
import { isValidUrl } from "../lib/validation";
import { logger } from "../lib/logger";
import { geocodeLocation } from "../lib/geocode";

const router: IRouter = Router();

router.post("/events", async (req, res): Promise<void> => {
  const parsed = CreateEventBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: parsed.error.message });
    return;
  }

  const data = parsed.data;
  if (!isValidUrl(data.url)) {
    res
      .status(400)
      .json({ message: "URL must start with https:// and be a valid link" });
    return;
  }

  const startDate = data.startDate ? new Date(data.startDate) : null;
  const endDate = data.endDate ? new Date(data.endDate) : null;
  if (startDate && Number.isNaN(startDate.getTime())) {
    res.status(400).json({ message: "Invalid startDate" });
    return;
  }
  if (endDate && Number.isNaN(endDate.getTime())) {
    res.status(400).json({ message: "Invalid endDate" });
    return;
  }

  const tags = Array.from(
    new Set(
      (data.tags ?? [])
        .map((t) => t.trim())
        .filter((t) => t.length > 0 && t.length < 60),
    ),
  ).slice(0, 12);

  const insertValue: InsertEvent = {
    title: data.title.trim().slice(0, 500),
    platform: "manual",
    type: data.type,
    url: data.url.trim(),
    image: data.image?.trim() || null,
    startDate,
    endDate,
    mode: data.mode,
    tags,
    organizer: data.organizer?.trim() || null,
    location: data.location?.trim() || null,
    prize: data.prize?.trim() || null,
    description: data.description?.trim() || null,
  };

  try {
    const [created] = await db
      .insert(eventsTable)
      .values(insertValue)
      .returning();
    if (!created) {
      res.status(500).json({ message: "Failed to create event" });
      return;
    }
    logger.info({ id: created.id, url: created.url }, "Manual event created");
    if (created.location) {
      void geocodeLocation(created.location)
        .then(async (coords) => {
          if (!coords) return;
          await db
            .update(eventsTable)
            .set({
              latitude: coords.latitude,
              longitude: coords.longitude,
            })
            .where(eq(eventsTable.id, created.id));
        })
        .catch((err) =>
          logger.warn({ err, id: created.id }, "Geocode for new event failed"),
        );
    }
    res.status(201).json(GetEventResponse.parse(serializeEvent(created)));
  } catch (err) {
    const code = (err as { code?: string; cause?: { code?: string } })?.code ??
      (err as { cause?: { code?: string } })?.cause?.code;
    const message = err instanceof Error ? err.message : String(err);
    if (
      code === "23505" ||
      /duplicate key|unique constraint/i.test(message)
    ) {
      res
        .status(409)
        .json({ message: "An event with this URL already exists" });
      return;
    }
    logger.error({ err }, "Failed to create event");
    res.status(500).json({ message: "Failed to create event" });
  }
});

router.get("/events/nearby", async (req, res): Promise<void> => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  const radius =
    req.query.radius !== undefined ? Number(req.query.radius) : 25;
  const limit = req.query.limit !== undefined ? Number(req.query.limit) : 200;
  const typeRaw =
    typeof req.query.type === "string" ? req.query.type : undefined;

  if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
    res.status(400).json({ message: "lat must be between -90 and 90" });
    return;
  }
  if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
    res.status(400).json({ message: "lng must be between -180 and 180" });
    return;
  }
  if (!Number.isFinite(radius) || radius <= 0 || radius > 20000) {
    res.status(400).json({ message: "radius must be between 0 and 20000 km" });
    return;
  }
  if (!Number.isFinite(limit) || limit < 1 || limit > 500) {
    res.status(400).json({ message: "limit must be between 1 and 500" });
    return;
  }
  const allowedTypes = ["hackathon", "webinar", "workshop", "all"] as const;
  const type =
    typeRaw && (allowedTypes as readonly string[]).includes(typeRaw)
      ? (typeRaw as (typeof allowedTypes)[number])
      : undefined;

  const typeFilter =
    type && type !== "all" ? sql`AND type = ${type}` : sql``;

  const rows = await db.execute(sql`
    SELECT * FROM (
      SELECT
        events.*,
        (
          6371 * acos(
            LEAST(1.0, GREATEST(-1.0,
              cos(radians(${lat})) *
              cos(radians(latitude)) *
              cos(radians(longitude) - radians(${lng})) +
              sin(radians(${lat})) *
              sin(radians(latitude))
            ))
          )
        ) AS distance_km
      FROM ${eventsTable}
      WHERE latitude IS NOT NULL
        AND longitude IS NOT NULL
        AND latitude BETWEEN -90 AND 90
        AND longitude BETWEEN -180 AND 180
        ${typeFilter}
    ) AS sub
    WHERE distance_km <= ${radius}
    ORDER BY distance_km ASC
    LIMIT ${limit}
  `);

  // drizzle returns { rows: ... } for raw queries
  const list = (rows as unknown as { rows: Record<string, unknown>[] }).rows ??
    (rows as unknown as Record<string, unknown>[]);

  const events = list.map((row) => {
    const e = row as Record<string, unknown>;
    const event = {
      id: e.id as number,
      title: e.title as string,
      platform: e.platform as string,
      type: e.type as string,
      url: e.url as string,
      image: (e.image ?? null) as string | null,
      startDate: e.start_date ? new Date(e.start_date as string) : null,
      endDate: e.end_date ? new Date(e.end_date as string) : null,
      mode: e.mode as string,
      tags: (e.tags ?? []) as string[],
      organizer: (e.organizer ?? null) as string | null,
      location: (e.location ?? null) as string | null,
      latitude: e.latitude as number | null,
      longitude: e.longitude as number | null,
      prize: (e.prize ?? null) as string | null,
      description: (e.description ?? null) as string | null,
      createdAt: new Date(e.created_at as string),
      updatedAt: new Date(e.updated_at as string),
    };
    return {
      ...serializeEvent(event),
      distanceKm: Number(e.distance_km),
    };
  });

  res.json({
    events,
    total: events.length,
    center: { lat, lng },
    radiusKm: radius,
  });
});

router.get("/events", async (req, res): Promise<void> => {
  const parsed = ListEventsQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ message: parsed.error.message });
    return;
  }

  const { type, platform, mode, tag, search, withCoords, limit, offset } =
    parsed.data;

  const conditions = [];
  if (type && type !== "all") conditions.push(eq(eventsTable.type, type));
  if (platform) conditions.push(eq(eventsTable.platform, platform));
  if (mode && mode !== "all") conditions.push(eq(eventsTable.mode, mode));
  if (tag) {
    conditions.push(sql`${tag} = ANY(${eventsTable.tags})`);
  }
  if (search) {
    const term = `%${search}%`;
    const titleMatch = ilike(eventsTable.title, term);
    const orgMatch = ilike(eventsTable.organizer, term);
    const orCondition = or(titleMatch, orgMatch);
    if (orCondition) conditions.push(orCondition);
  }
  if (withCoords) {
    conditions.push(isNotNull(eventsTable.latitude));
    conditions.push(isNotNull(eventsTable.longitude));
  }

  const where =
    conditions.length === 0
      ? undefined
      : conditions.length === 1
        ? conditions[0]
        : and(...conditions);

  const baseQuery = where
    ? db.select().from(eventsTable).where(where)
    : db.select().from(eventsTable);

  const events = await baseQuery
    .orderBy(
      sql`CASE WHEN ${eventsTable.endDate} IS NULL THEN 1 ELSE 0 END`,
      asc(eventsTable.endDate),
      desc(eventsTable.createdAt),
    )
    .limit(limit)
    .offset(offset);

  const totalQuery = where
    ? db
        .select({ count: sql<number>`count(*)::int` })
        .from(eventsTable)
        .where(where)
    : db.select({ count: sql<number>`count(*)::int` }).from(eventsTable);

  const [totalRow] = await totalQuery;
  const total = totalRow?.count ?? 0;

  res.json(
    ListEventsResponse.parse({
      events: events.map(serializeEvent),
      total,
    }),
  );
});

router.get("/events/:id", async (req, res): Promise<void> => {
  const params = GetEventParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ message: params.error.message });
    return;
  }

  const [event] = await db
    .select()
    .from(eventsTable)
    .where(eq(eventsTable.id, params.data.id));

  if (!event) {
    res.status(404).json({ message: "Event not found" });
    return;
  }

  res.json(GetEventResponse.parse(serializeEvent(event)));
});

function serializeEvent(event: typeof eventsTable.$inferSelect) {
  return {
    id: event.id,
    title: event.title,
    platform: event.platform,
    type: event.type,
    url: event.url,
    image: event.image,
    startDate: event.startDate ? event.startDate.toISOString() : null,
    endDate: event.endDate ? event.endDate.toISOString() : null,
    mode: event.mode,
    tags: event.tags ?? [],
    organizer: event.organizer,
    location: event.location,
    latitude: event.latitude,
    longitude: event.longitude,
    prize: event.prize,
    description: event.description,
    createdAt: event.createdAt.toISOString(),
    updatedAt: event.updatedAt.toISOString(),
  };
}

export { serializeEvent };
export default router;
