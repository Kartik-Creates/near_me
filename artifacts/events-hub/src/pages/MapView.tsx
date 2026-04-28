import { useEffect, useMemo, useState } from "react";
import { MapContainer, TileLayer, Marker, Popup, useMap } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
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
import { MapPin, AlertCircle, ExternalLink } from "lucide-react";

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
}

function FitBounds({ events }: { events: MarkerEvent[] }) {
  const map = useMap();
  useEffect(() => {
    if (events.length === 0) return;
    const bounds = L.latLngBounds(
      events.map((e) => [e.latitude, e.longitude] as [number, number]),
    );
    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [40, 40], maxZoom: 8 });
    }
  }, [events, map]);
  return null;
}

const TYPE_COLORS: Record<string, string> = {
  hackathon: "#06b6d4",
  webinar: "#a855f7",
  workshop: "#f97316",
  other: "#64748b",
};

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

export default function MapView() {
  const [typeFilter, setTypeFilter] = useState<
    "all" | "hackathon" | "webinar" | "workshop"
  >("all");

  const { data, isLoading, isError } = useListEvents({
    withCoords: true,
    limit: 200,
    ...(typeFilter !== "all" ? { type: typeFilter } : {}),
  });

  const markers: MarkerEvent[] = useMemo(() => {
    if (!data?.events) return [];
    return data.events
      .filter(
        (e): e is typeof e & { latitude: number; longitude: number } =>
          typeof e.latitude === "number" && typeof e.longitude === "number",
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
                <h1 className="text-lg font-bold tracking-tight">
                  Event Map
                </h1>
                <p className="text-xs text-muted-foreground font-mono">
                  {isLoading
                    ? "Loading locations..."
                    : `${markers.length} geotagged event${markers.length === 1 ? "" : "s"}`}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Select
                value={typeFilter}
                onValueChange={(v) =>
                  setTypeFilter(v as typeof typeFilter)
                }
              >
                <SelectTrigger className="w-[160px] bg-background border-border/50 font-mono text-xs">
                  <SelectValue placeholder="Event Type" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Types</SelectItem>
                  <SelectItem value="hackathon">Hackathons</SelectItem>
                  <SelectItem value="webinar">Webinars</SelectItem>
                  <SelectItem value="workshop">Workshops</SelectItem>
                </SelectContent>
              </Select>

              <div className="hidden md:flex items-center gap-2">
                {Object.entries(TYPE_COLORS)
                  .filter(([k]) => k !== "other")
                  .map(([type, color]) => (
                    <Badge
                      key={type}
                      variant="outline"
                      className="font-mono text-[10px] uppercase border-border/50"
                    >
                      <span
                        className="inline-block w-2 h-2 rounded-full mr-1.5"
                        style={{ background: color }}
                      />
                      {type}
                    </Badge>
                  ))}
              </div>
            </div>
          </div>
        </div>

        <div className="container mx-auto px-4 py-6 flex-grow flex flex-col">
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
                scrollWheelZoom
                style={{ height: "100%", width: "100%" }}
              >
                <TileLayer
                  attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                  url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                />
                <FitBounds events={markers} />
                {markers.map((event) => (
                  <Marker
                    key={event.id}
                    position={[event.latitude, event.longitude]}
                    icon={coloredIcon(event.type)}
                  >
                    <Popup>
                      <div className="min-w-[220px] space-y-2">
                        <div className="flex items-center gap-2">
                          <span
                            className="inline-block w-2 h-2 rounded-full"
                            style={{
                              background:
                                TYPE_COLORS[event.type] ?? TYPE_COLORS.other,
                            }}
                          />
                          <span className="text-[10px] font-mono uppercase tracking-wider text-gray-500">
                            {event.type}
                          </span>
                        </div>
                        <div className="font-bold text-sm leading-tight text-gray-900">
                          {event.title}
                        </div>
                        {event.location && (
                          <div className="text-xs text-gray-600 flex items-start gap-1">
                            <MapPin className="w-3 h-3 mt-0.5 shrink-0" />
                            <span>{event.location}</span>
                          </div>
                        )}
                        {event.organizer && (
                          <div className="text-xs text-gray-500 font-mono">
                            by {event.organizer}
                          </div>
                        )}
                        <div className="flex gap-2 pt-1">
                          <Link
                            href={`/events/${event.id}`}
                            className="text-xs font-semibold text-primary hover:underline"
                          >
                            Details
                          </Link>
                          <a
                            href={event.url}
                            target="_blank"
                            rel="noreferrer noopener"
                            className="text-xs font-semibold text-primary hover:underline inline-flex items-center gap-1"
                          >
                            Open <ExternalLink className="w-3 h-3" />
                          </a>
                        </div>
                      </div>
                    </Popup>
                  </Marker>
                ))}
              </MapContainer>
            </div>
          )}

          {!isLoading && !isError && markers.length === 0 && (
            <div className="mt-6 py-12 flex flex-col items-center justify-center text-center border border-dashed border-border/50 rounded-xl bg-secondary/10">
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
