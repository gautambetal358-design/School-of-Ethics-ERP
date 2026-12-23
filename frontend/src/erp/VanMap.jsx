import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

const dot = (color, size = 16) => L.divIcon({ className: "", iconSize: [size, size], iconAnchor: [size / 2, size / 2], html: `<span class="vm-dot" style="width:${size}px;height:${size}px;background:${color}"></span>` });
const VAN = (stale) => L.divIcon({ className: "", iconSize: [38, 38], iconAnchor: [19, 19], html: `<span class="vm-van${stale ? " stale" : ""}">VAN</span>` });

// Street map with the van's position, the path it has driven, the stops whose position is known and the school.
export function VanMap({ last, track = [], school, stops = [], stale }) {
  const box = useRef(null);
  const map = useRef(null);
  const layer = useRef(null);
  const fitted = useRef(false);
  useEffect(() => {
    map.current = L.map(box.current, { zoomControl: true, attributionControl: true }).setView([20.55, 78.84], 12);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(map.current);
    layer.current = L.layerGroup().addTo(map.current);
    return () => map.current.remove();
  }, []);
  useEffect(() => {
    layer.current.clearLayers();
    const points = [];
    if (track.length > 1) L.polyline(track, { color: "#1583d8", weight: 4, opacity: 0.8 }).addTo(layer.current);
    stops.filter((s) => s.lat != null).forEach((s) => { L.marker([s.lat, s.lng], { icon: dot("#f59e0b") }).bindTooltip(s.name).addTo(layer.current); points.push([s.lat, s.lng]); });
    if (school?.lat != null) { L.marker([school.lat, school.lng], { icon: dot("#17803d", 20) }).bindTooltip("School").addTo(layer.current); points.push([school.lat, school.lng]); }
    if (last) { L.marker([last.lat, last.lng], { icon: VAN(stale), zIndexOffset: 500 }).addTo(layer.current); points.push([last.lat, last.lng]); }
    if (!points.length) return;
    if (!fitted.current) { map.current.fitBounds(points, { padding: [40, 40], maxZoom: 16 }); fitted.current = true; } else if (last && !map.current.getBounds().pad(-0.15).contains([last.lat, last.lng])) map.current.panTo([last.lat, last.lng]);
  }, [last, track, school, stops, stale]);
  return <div ref={box} className="vm-map" data-testid="van-map" />;
}
