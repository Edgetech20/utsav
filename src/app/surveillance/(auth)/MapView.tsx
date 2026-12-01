"use client";
/// <reference types="google.maps" />
// Google Maps (Maps JavaScript API). Browser key: NEXT_PUBLIC_GOOGLE_MAPS_KEY.

import { useEffect, useRef, useState } from "react";
import type { Ring, MapViewCfg } from "./shared";

export type MapZone = { id: number; name: string; ring: Ring | null; color: string; fillOpacity?: number; label?: string; selected?: boolean; dashed?: boolean };
export type MapPin = { id: number; lat: number; lng: number; color: string; label: string };

type Props = {
  zones: MapZone[];
  geofence?: Ring | null;
  pins?: MapPin[];
  view?: MapViewCfg | null;
  dark?: boolean;
  height?: number | string;
  onZoneClick?: (id: number) => void;
  onMapClick?: (lat: number, lng: number) => void;
  /** Vertices being drawn (shown as an outline). */
  draft?: Ring | null;
  /** Called with the map's current view, e.g. for "save as default view". */
  viewRef?: React.MutableRefObject<(() => MapViewCfg) | null>;
  /** Jump here whenever this object changes (e.g. a searched place). */
  focus?: MapViewCfg | null;
};

const KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY;
const INDIA: MapViewCfg = { lat: 22.5, lng: 82, zoom: 5 };
const toPath = (r: Ring) => r.map(([lng, lat]) => ({ lat, lng }));

let loader: Promise<void> | null = null;
function loadGoogle() {
  return (loader ??= new Promise<void>((resolve, reject) => {
    const w = window as unknown as Record<string, unknown>;
    w.__gmapsReady = () => resolve();
    w.gm_authFailure = () => window.dispatchEvent(new Event("gmaps-auth-failed")); // Google's hook: key refused for this site
    const s = document.createElement("script");
    s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(KEY!)}&v=weekly&loading=async&libraries=marker&callback=__gmapsReady`;
    s.async = true;
    s.onerror = () => { loader = null; s.remove(); reject(new Error("load")); };
    document.head.appendChild(s);
  }));
}

/** Text label / dot as an advanced marker. */
function el(html: string, css: string, title?: string) {
  const d = document.createElement("div");
  d.style.cssText = css; d.textContent = html; if (title) d.title = title;
  return d;
}

export default function MapView({ zones, geofence, pins, view, dark, height = 420, onZoneClick, onMapClick, draft, viewRef, focus }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<google.maps.Map | null>(null);
  const drawn = useRef<Array<{ setMap(m: null): void } | google.maps.marker.AdvancedMarkerElement>>([]);
  const fitted = useRef(false);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(!KEY);
  // latest callbacks without re-creating the map
  const cb = useRef({ onZoneClick, onMapClick });
  cb.current = { onZoneClick, onMapClick };

  useEffect(() => {
    if (!KEY) return;
    let dead = false;
    const refused = () => setFailed(true);
    window.addEventListener("gmaps-auth-failed", refused);
    loadGoogle().then(() => {
      if (dead || !box.current || map.current) return;
      const v = view ?? INDIA;
      const m = new google.maps.Map(box.current, {
        center: { lat: v.lat, lng: v.lng }, zoom: v.zoom, mapId: "DEMO_MAP_ID",
        colorScheme: dark ? google.maps.ColorScheme.DARK : google.maps.ColorScheme.LIGHT,
        streetViewControl: false, fullscreenControl: false, mapTypeControl: false, clickableIcons: false, gestureHandling: "greedy",
      });
      m.addListener("click", (e: google.maps.MapMouseEvent) => e.latLng && cb.current.onMapClick?.(e.latLng.lat(), e.latLng.lng()));
      map.current = m;
      if (viewRef) viewRef.current = () => ({ lat: m.getCenter()!.lat(), lng: m.getCenter()!.lng(), zoom: m.getZoom()! });
      fitted.current = !!view;
      setReady(true);
    }).catch(() => !dead && setFailed(true));
    return () => { dead = true; window.removeEventListener("gmaps-auth-failed", refused); };
    // the map is created once; later prop changes redraw the overlays below
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const m = map.current;
    if (!ready || !m) return;
    m.setOptions({ draggableCursor: onMapClick ? "crosshair" : null });
    for (const o of drawn.current) "setMap" in o ? o.setMap(null) : (o.map = null);
    drawn.current = [];
    const add = <T extends (typeof drawn.current)[number]>(o: T) => (drawn.current.push(o), o);
    const bounds = new google.maps.LatLngBounds();
    let any = false;

    if (geofence) {
      const path = toPath(geofence);
      path.forEach(p => bounds.extend(p)); any = true;
      // dashed outline: Google polygons have no dash, so a polyline of short segments
      add(new google.maps.Polyline({
        map: m, path: [...path, path[0]], clickable: false, strokeOpacity: 0,
        icons: [{ icon: { path: "M 0,-1 0,1", strokeOpacity: 1, strokeColor: dark ? "#E2E8F0" : "#1E293B", scale: 2 }, offset: "0", repeat: "12px" }],
      }));
    }
    for (const z of zones) {
      if (!z.ring) continue;
      const path = toPath(z.ring);
      path.forEach(p => bounds.extend(p)); any = true;
      const poly = add(new google.maps.Polygon({
        map: m, paths: path, clickable: !!onZoneClick, // while drawing, clicks must reach the map
        strokeColor: z.selected ? (dark ? "#FFFFFF" : "#0F172A") : z.color, strokeWeight: z.selected ? 3 : 2, strokeOpacity: z.dashed ? 0.5 : 1,
        fillColor: z.color, fillOpacity: z.fillOpacity ?? 0.25,
      }));
      poly.addListener("click", () => cb.current.onZoneClick?.(z.id));
      const c = new google.maps.LatLngBounds(); path.forEach(p => c.extend(p));
      add(new google.maps.marker.AdvancedMarkerElement({
        map: m, position: c.getCenter(), gmpClickable: false,
        content: el(z.label ?? z.name, `transform:translateY(50%);pointer-events:none;white-space:nowrap;font:600 11px/1.2 system-ui,sans-serif;padding:2px 6px;border-radius:4px;${dark ? "background:rgba(15,23,42,.85);color:#F1F5F9" : "background:rgba(255,255,255,.92);color:#0F172A"}`),
      }));
    }
    for (const pin of pins ?? []) {
      bounds.extend({ lat: pin.lat, lng: pin.lng }); any = true;
      add(new google.maps.marker.AdvancedMarkerElement({
        map: m, position: { lat: pin.lat, lng: pin.lng }, title: pin.label,
        content: el("", `width:12px;height:12px;border-radius:50%;transform:translateY(50%);border:1.5px solid #0F172A;background:${pin.color}`, pin.label),
      }));
    }
    if (draft?.length) {
      const path = toPath(draft);
      add(new google.maps.Polyline({ map: m, path: draft.length > 2 ? [...path, path[0]] : path, clickable: false, strokeColor: "#C9A96E", strokeWeight: 3 }));
      for (const p of path) add(new google.maps.marker.AdvancedMarkerElement({
        map: m, position: p, gmpClickable: false,
        content: el("", "width:8px;height:8px;border-radius:50%;transform:translateY(50%);pointer-events:none;border:2px solid #C9A96E;background:#fff"),
      }));
    }
    // first time there is something to show and no saved view: zoom to it
    if (!fitted.current && any) { m.fitBounds(bounds, 24); fitted.current = true; }
  }); // cheap: a few overlays; redraw on every render keeps it in sync with props

  useEffect(() => {
    if (focus && map.current) { map.current.setCenter({ lat: focus.lat, lng: focus.lng }); map.current.setZoom(focus.zoom); fitted.current = true; }
  }, [focus, ready]);

  if (failed) return (
    <div style={{ height, width: "100%", borderRadius: 12, display: "flex", alignItems: "center", justifyContent: "center", textAlign: "center", padding: 16, boxSizing: "border-box",
      background: dark ? "#0B1220" : "#F1F5F9", color: dark ? "#94A3B8" : "#64748B", fontSize: 13 }}>
      {KEY ? `Google refused the map key for ${typeof window !== "undefined" ? window.location.host : "this site"}. In Google Cloud → Credentials, add it to the key's website list and allow Maps JavaScript API.` : "Map needs NEXT_PUBLIC_GOOGLE_MAPS_KEY in .env (Maps JavaScript API)."}
    </div>
  );
  return <div ref={box} style={{ isolation: "isolate", zIndex: 0, height, width: "100%", borderRadius: 12, overflow: "hidden", background: dark ? "#0B1220" : "#E2E8F0", }} />;
}
