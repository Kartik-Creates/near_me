import { useEffect, useMemo, useRef, useState } from "react";
import {
  MapContainer,
  TileLayer,
  Marker,
  Popup,
  Circle,
  useMap,
} from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import "leaflet.markercluster/dist/MarkerCluster.css";
import "leaflet.markercluster/dist/MarkerCluster.Default.css";
import "leaflet.markercluster";
import { Link } from "wouter";
import { useListEvents } from "@workspace/api-client-react";
import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  MapPin,
  AlertCircle,
  Navigation,
  LocateFixed,
  X,
} from "lucide-react";

import markerIcon2x from "leaflet/dist/images/marker-icon-2x.png";
import markerIcon from "leaflet/dist/images/marker-icon.png";
import markerShadow from "leaflet/dist/images/marker-shadow.png";

const DefaultIcon = L.icon({
  iconRetinaUrl: markerIcon2x,
  iconUrl: markerIcon,
  shadowUrl: markerShadow,
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  shadowSize: [41, 41],
});

L.Marker.prototype.options.icon = DefaultIcon;

interface MarkerEvent {
  id: number;
  title: string;
  url: string;
  type: "hackathon" | "webinar" | "workshop" | "other";
  location?: string | null;
  organizer?: string | null;
  latitude: number;
  longitude: number;
  distanceKm?: number;
}

const TYPE_COLORS: Record<string, string> = {
  hackathon: "#06b6d4",
  webinar: "#a855f7",
  workshop: "#f97316",
  other: "#64748b",
};

const RADIUS_OPTIONS = [
  { label: "10 km", value: 10 },
  { label: "25 km", value: 25 },
  { label: "50 km", value: 50 },
  { label: "100 km", value: 100 },
  { label: "250 km", value: 250 },
  { label: "500 km", value: 500 },
  { label: "1000 km", value: 1000 },
  { label: "Any distance", value: 0 },
];

// World bounds — used to prevent panning into infinite copies of the map.
const WORLD_BOUNDS: L.LatLngBoundsExpression = [
  [-85, -180],
  [85, 180],
];

function haversineKm(
  a: { lat: number; lon: number },
  b: { lat: number; lon: number },
): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const sinDLat = Math.sin(dLat / 2);
  const sinDLon = Math.sin(dLon / 2);
  const h =
    sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLon * sinDLon;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

function MapBoundsLock() {
  const map = useMap();
  useEffect(() => {
    map.setMaxBounds(WORLD_BOUNDS);
    map.options.maxBoundsViscosity = 1.0;
    map.setMinZoom(2);
    map.setMaxZoom(18);
  }, [map]);
  return null;
}

function FitBounds({
  events,
  user,
  radiusKm,
}: {
  events: MarkerEvent[];
  user: { lat: number; lon: number } | null;
  radiusKm: number;
}) {
  const map = useMap();
  useEffect(() => {
    const points: [number, number][] = events.map((e) => [
      e.latitude,
      e.longitude,
    ]);
    if (user) {
      points.push([user.lat, user.lon]);
      if (radiusKm > 0) {
        // Estimate the bounding box of the circle analytically — calling
        // L.circle().getBounds() requires the circle to be attached to a map.
        const latDelta = radiusKm / 111;
        const cosLat = Math.cos((user.lat * Math.PI) / 180);
        const lonDelta = radiusKm / (111 * Math.max(0.01, cosLat));
        points.push([user.lat + latDelta, user.lon + lonDelta]);
        points.push([user.lat - latDelta, user.lon - lonDelta]);
      }
    }
    if (points.length === 0) return;
    const bounds = L.latLngBounds(points);
    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [40, 40], maxZoom: 10 });
    }
  }, [events, user, radiusKm, map]);
  return null;
}

function coloredIcon(type: string): L.DivIcon {
  const color = TYPE_COLORS[type] ?? TYPE_COLORS.other;
  return L.divIcon({
    className: "custom-event-marker",
    html: `
      <div style="
        width: 28px; height: 28px;
        border-radius: 50% 50% 50% 0;
        background: ${color};
        transform: rotate(-45deg);
        box-shadow: 0 2px 8px rgba(0,0,0,0.4);
        border: 2px solid white;
        display: flex; align-items: center; justify-content: center;
      ">
        <div style="
          width: 10px; height: 10px;
          background: white;
          border-radius: 50%;
          transform: rotate(45deg);
        "></div>
      </div>
    `,
    iconSize: [28, 28],
    iconAnchor: [14, 28],
    popupAnchor: [0, -28],
  });
}

const userIcon = L.divIcon({
  className: "user-location-marker",
  html: `
    <div style="position: relative; width: 22px; height: 22px;">
      <div style="
        position: absolute; inset: 0;
        border-radius: 50%;
        background: #3b82f6;
        opacity: 0.3;
        animation: pulse 2s ease-out infinite;
      "></div>
      <div style="
        position: absolute; top: 4px; left: 4px;
        width: 14px; height: 14px;
        border-radius: 50%;
        background: #3b82f6;
        border: 3px solid white;
        box-shadow: 0 2px 6px rgba(0,0,0,0.4);
      "></div>
    </div>
    <style>
      @keyframes pulse {
        0% { transform: scale(0.6); opacity: 0.6; }
        100% { transform: scale(2.2); opacity: 0; }
      }
    </style>
  `,
  iconSize: [22, 22],
  iconAnchor: [11, 11],
});

/** Renders all event markers inside a leaflet.markercluster group. */
function ClusteredEventMarkers({ events }: { events: MarkerEvent[] }) {
  const map = useMap();
  const clusterRef = useRef<L.MarkerClusterGroup | null>(null);

  useEffect(() => {
    // Create cluster group lazily and only once
    const group = L.markerClusterGroup({
      showCoverageOnHover: false,
      spiderfyOnMaxZoom: true,
      maxClusterRadius: 60,
      chunkedLoading: true,
      disableClusteringAtZoom: 12,
    });
    clusterRef.current = group;
    map.addLayer(group);
    return () => {
      map.removeLayer(group);
      clusterRef.current = null;
    };
  }, [map]);

  useEffect(() => {
    const group = clusterRef.current;
    if (!group) return;
    group.clearLayers();
    for (const event of events) {
      const marker = L.marker([event.latitude, event.longitude], {
        icon: coloredIcon(event.type),
      });
      const distanceHtml =
        event.distanceKm !== undefined
          ? `<span style="font-family: 'JetBrains Mono', monospace; font-size: 10px; color: #2563eb;">
              ${event.distanceKm < 10 ? event.distanceKm.toFixed(1) : Math.round(event.distanceKm)} km
            </span>`
          : "";
      const locationHtml = event.location
        ? `<div style="font-size: 12px; color: #4b5563; margin-top: 4px;">${escapeHtml(event.location)}</div>`
        : "";
      const organizerHtml = event.organizer
        ? `<div style="font-size: 11px; color: #6b7280; font-family: 'JetBrains Mono', monospace; margin-top: 2px;">by ${escapeHtml(event.organizer)}</div>`
        : "";
      const color = TYPE_COLORS[event.type] ?? TYPE_COLORS.other;
      const popupHtml = `
        <div style="min-width: 220px;">
          <div style="display: flex; align-items: center; gap: 6px; margin-bottom: 6px;">
            <span style="display: inline-block; width: 8px; height: 8px; border-radius: 50%; background: ${color};"></span>
            <span style="font-family: 'JetBrains Mono', monospace; font-size: 10px; text-transform: uppercase; letter-spacing: 0.05em; color: #6b7280;">
              ${event.type}
            </span>
            <span style="margin-left: auto;">${distanceHtml}</span>
          </div>
          <div style="font-weight: 700; font-size: 14px; line-height: 1.3; color: #111827;">
            ${escapeHtml(event.title)}
          </div>
          ${locationHtml}
          ${organizerHtml}
          <div style="display: flex; gap: 10px; margin-top: 8px;">
            <a href="/events/${event.id}" style="font-size: 12px; font-weight: 600; color: #06b6d4; text-decoration: none;">Details</a>
            <a href="${escapeAttr(event.url)}" target="_blank" rel="noreferrer noopener" style="font-size: 12px; font-weight: 600; color: #06b6d4; text-decoration: none;">Open ↗</a>
          </div>
        </div>
      `;
      marker.bindPopup(popupHtml);
      group.addLayer(marker);
    }
  }, [events]);

  return null;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeAttr(value: string): string {
  return escapeHtml(value);
}

export default function MapView() {
  const [typeFilter, setTypeFilter] = useState<
    "all" | "hackathon" | "webinar" | "workshop"
  >("all");

  const [userLocation, setUserLocation] = useState<{
    lat: number;
    lon: number;
  } | null>(null);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [radiusKm, setRadiusKm] = useState<number>(50);

  const { data, isLoading, isError } = useListEvents({
    withCoords: true,
    limit: 200,
    ...(typeFilter !== "all" ? { type: typeFilter } : {}),
  });

  const allMarkers: MarkerEvent[] = useMemo(() => {
    if (!data?.events) return [];
    return data.events
      .filter(
        (e): e is typeof e & { latitude: number; longitude: number } =>
          typeof e.latitude === "number" &&
          typeof e.longitude === "number" &&
          // Sanity-check coordinates (haversine breaks on out-of-range values)
          e.latitude >= -90 &&
          e.latitude <= 90 &&
          e.longitude >= -180 &&
          e.longitude <= 180,
      )
      .map((e) => ({
        id: e.id,
        title: e.title,
        url: e.url,
        type: e.type,
        location: e.location,
        organizer: e.organizer,
        latitude: e.latitude,
        longitude: e.longitude,
      }));
  }, [data]);

  const visibleMarkers: MarkerEvent[] = useMemo(() => {
    if (!userLocation) return allMarkers;
    const withDistance = allMarkers.map((m) => ({
      ...m,
      distanceKm: haversineKm(userLocation, {
        lat: m.latitude,
        lon: m.longitude,
      }),
    }));
    const filtered =
      radiusKm > 0
        ? withDistance.filter((m) => (m.distanceKm ?? Infinity) <= radiusKm)
        : withDistance;
    return filtered.sort(
      (a, b) => (a.distanceKm ?? 0) - (b.distanceKm ?? 0),
    );
  }, [allMarkers, userLocation, radiusKm]);

  const requestLocation = () => {
    if (!("geolocation" in navigator)) {
      setLocationError("Geolocation is not supported by your browser.");
      return;
    }
    setLocating(true);
    setLocationError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserLocation({
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
        });
        setLocating(false);
      },
      (err) => {
        setLocating(false);
        if (err.code === err.PERMISSION_DENIED) {
          setLocationError(
            "Location access was denied. Allow it in your browser settings to use Near Me.",
          );
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          setLocationError("Location unavailable. Try again in a moment.");
        } else if (err.code === err.TIMEOUT) {
          setLocationError("Locating you took too long. Try again.");
        } else {
          setLocationError("Could not get your location.");
        }
      },
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 },
    );
  };

  const clearLocation = () => {
    setUserLocation(null);
    setLocationError(null);
  };

  const nearestForList = useMemo(
    () => visibleMarkers.slice(0, 5),
    [visibleMarkers],
  );

  return (
    <div className="min-h-screen flex flex-col bg-background selection:bg-primary/30">
      <Header />

      <main className="flex-grow flex flex-col">
        <div className="bg-secondary/30 border-b border-border/50 sticky top-16 z-40 backdrop-blur-md">
          <div className="container mx-auto px-4 py-4 flex flex-col md:flex-row gap-4 items-start md:items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="bg-primary/10 p-2 rounded-lg border border-primary/20">
                <MapPin className="w-5 h-5 text-primary" />
              </div>
              <div>
                <h1 className="text-lg font-bold tracking-tight">Event Map</h1>
                <p className="text-xs text-muted-foreground font-mono">
                  {isLoading
                    ? "Loading locations..."
                    : userLocation
                      ? `${visibleMarkers.length} of ${allMarkers.length} events ${
                          radiusKm > 0
                            ? `within ${radiusKm} km`
                            : "(any distance)"
                        }`
                      : `${allMarkers.length} geotagged event${allMarkers.length === 1 ? "" : "s"}`}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Select
                value={typeFilter}
                onValueChange={(v) => setTypeFilter(v as typeof typeFilter)}
              >
                <SelectTrigger className="w-[150px] bg-background border-border/50 font-mono text-xs">
                  <SelectValue placeholder="Event Type" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Types</SelectItem>
                  <SelectItem value="hackathon">Hackathons</SelectItem>
                  <SelectItem value="webinar">Webinars</SelectItem>
                  <SelectItem value="workshop">Workshops</SelectItem>
                </SelectContent>
              </Select>

              {userLocation && (
                <Select
                  value={String(radiusKm)}
                  onValueChange={(v) => setRadiusKm(Number(v))}
                >
                  <SelectTrigger className="w-[150px] bg-background border-border/50 font-mono text-xs">
                    <SelectValue placeholder="Radius" />
                  </SelectTrigger>
                  <SelectContent>
                    {RADIUS_OPTIONS.map((o) => (
                      <SelectItem key={o.value} value={String(o.value)}>
                        {o.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}

              {userLocation ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={clearLocation}
                  className="text-xs h-9 border-border/50"
                >
                  <X className="w-3.5 h-3.5 mr-1.5" />
                  Clear location
                </Button>
              ) : (
                <Button
                  size="sm"
                  onClick={requestLocation}
                  disabled={locating}
                  className="text-xs h-9 bg-primary text-primary-foreground hover:bg-primary/90 font-semibold"
                >
                  <LocateFixed
                    className={`w-3.5 h-3.5 mr-1.5 ${locating ? "animate-spin" : ""}`}
                  />
                  {locating ? "Locating..." : "Near me"}
                </Button>
              )}
            </div>
          </div>

          {locationError && (
            <div className="container mx-auto px-4 pb-3">
              <div className="text-xs font-mono text-destructive bg-destructive/10 border border-destructive/30 rounded-md px-3 py-2 flex items-start gap-2">
                <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                <span>{locationError}</span>
              </div>
            </div>
          )}
        </div>

        <div className="container mx-auto px-4 py-6 flex-grow flex flex-col gap-6">
          <div className="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-6">
            {isError ? (
              <div className="py-20 text-center border border-dashed border-destructive/50 rounded-xl bg-destructive/10">
                <AlertCircle className="w-10 h-10 text-destructive mx-auto mb-4" />
                <h3 className="text-lg font-bold text-foreground mb-2">
                  Failed to load map
                </h3>
                <p className="text-muted-foreground font-mono">
                  Check your connection and try again.
                </p>
              </div>
            ) : isLoading ? (
              <Skeleton className="w-full h-[600px] rounded-xl" />
            ) : (
              <div className="relative w-full h-[600px] rounded-xl overflow-hidden border border-border/50 bg-secondary/20">
                <MapContainer
                  center={[20.5937, 78.9629]}
                  zoom={3}
                  minZoom={2}
                  maxZoom={18}
                  scrollWheelZoom
                  worldCopyJump={false}
                  maxBounds={WORLD_BOUNDS}
                  maxBoundsViscosity={1.0}
                  style={{ height: "100%", width: "100%" }}
                >
                  <TileLayer
                    attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                    url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                    noWrap
                    bounds={WORLD_BOUNDS}
                  />
                  <MapBoundsLock />
                  <FitBounds
                    events={visibleMarkers}
                    user={userLocation}
                    radiusKm={radiusKm}
                  />

                  {userLocation && (
                    <Marker
                      position={[userLocation.lat, userLocation.lon]}
                      icon={userIcon}
                    >
                      <Popup>
                        <div className="text-sm">
                          <div className="font-bold text-gray-900">
                            You are here
                          </div>
                          <div className="text-xs text-gray-600 font-mono mt-1">
                            {userLocation.lat.toFixed(4)},{" "}
                            {userLocation.lon.toFixed(4)}
                          </div>
                        </div>
                      </Popup>
                    </Marker>
                  )}

                  {userLocation && radiusKm > 0 && (
                    <Circle
                      center={[userLocation.lat, userLocation.lon]}
                      radius={radiusKm * 1000}
                      pathOptions={{
                        color: "#3b82f6",
                        weight: 1.5,
                        opacity: 0.8,
                        fillColor: "#3b82f6",
                        fillOpacity: 0.08,
                      }}
                    />
                  )}

                  <ClusteredEventMarkers events={visibleMarkers} />
                </MapContainer>
              </div>
            )}

            <aside className="hidden lg:flex flex-col gap-3">
              <div className="rounded-xl border border-border/50 bg-secondary/20 p-4">
                <div className="flex items-center gap-2 mb-3">
                  <Navigation className="w-4 h-4 text-primary" />
                  <h2 className="font-bold text-sm">
                    {userLocation ? "Closest events" : "Event types"}
                  </h2>
                </div>

                {userLocation ? (
                  nearestForList.length === 0 ? (
                    <p className="text-xs text-muted-foreground font-mono">
                      No events {radiusKm > 0 ? `within ${radiusKm} km` : ""}.
                      Try a wider radius.
                    </p>
                  ) : (
                    <ul className="space-y-2">
                      {nearestForList.map((event) => (
                        <li
                          key={event.id}
                          className="border border-border/40 rounded-lg p-2.5 bg-background/60 hover:border-primary/40 transition-colors"
                        >
                          <Link
                            href={`/events/${event.id}`}
                            className="block group"
                          >
                            <div className="flex items-start justify-between gap-2 mb-1">
                              <span
                                className="inline-block w-2 h-2 rounded-full mt-1.5"
                                style={{
                                  background:
                                    TYPE_COLORS[event.type] ??
                                    TYPE_COLORS.other,
                                }}
                              />
                              <span className="text-[10px] font-mono text-blue-500 ml-auto inline-flex items-center gap-1 shrink-0">
                                <Navigation className="w-2.5 h-2.5" />
                                {event.distanceKm !== undefined
                                  ? event.distanceKm < 10
                                    ? `${event.distanceKm.toFixed(1)} km`
                                    : `${Math.round(event.distanceKm)} km`
                                  : ""}
                              </span>
                            </div>
                            <div className="text-xs font-semibold text-foreground line-clamp-2 group-hover:text-primary transition-colors">
                              {event.title}
                            </div>
                            {event.location && (
                              <div className="text-[10px] text-muted-foreground font-mono mt-1 truncate">
                                {event.location}
                              </div>
                            )}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )
                ) : (
                  <div className="flex flex-col gap-2">
                    {Object.entries(TYPE_COLORS)
                      .filter(([k]) => k !== "other")
                      .map(([type, color]) => (
                        <Badge
                          key={type}
                          variant="outline"
                          className="font-mono text-[10px] uppercase border-border/50 self-start"
                        >
                          <span
                            className="inline-block w-2 h-2 rounded-full mr-1.5"
                            style={{ background: color }}
                          />
                          {type}
                        </Badge>
                      ))}
                    <p className="text-[11px] text-muted-foreground font-mono mt-2 leading-relaxed">
                      Tap{" "}
                      <span className="text-foreground font-semibold">
                        Near me
                      </span>{" "}
                      to see the closest events to your location and filter by
                      radius. Markers are clustered for performance.
                    </p>
                  </div>
                )}
              </div>
            </aside>
          </div>

          {!isLoading && !isError && allMarkers.length === 0 && (
            <div className="py-12 flex flex-col items-center justify-center text-center border border-dashed border-border/50 rounded-xl bg-secondary/10">
              <div className="bg-background p-4 rounded-full mb-4 border border-border">
                <MapPin className="w-8 h-8 text-muted-foreground" />
              </div>
              <h3 className="text-xl font-bold text-foreground mb-2">
                No geotagged events yet
              </h3>
              <p className="text-muted-foreground font-mono mb-2 max-w-md">
                Events are geocoded in the background after each scrape. Check
                back in a moment, or trigger a scrape.
              </p>
              <Link
                href="/scrape"
                className="text-sm text-primary hover:underline mt-2"
              >
                Go to Data Pipeline →
              </Link>
            </div>
          )}
        </div>
      </main>

      <Footer />
    </div>
  );
}
