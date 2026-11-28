import { useEffect } from 'react';
import { MapContainer, TileLayer, Marker, Popup, useMap, CircleMarker } from 'react-leaflet';
import L from 'leaflet';
import { Link } from 'react-router-dom';
import { useApp } from '../store';

const COLORS: Record<string, string> = { doctor: '#0f766e', facility: '#1d4ed8', alt_centre: '#7c3aed', alt_practitioner: '#c026d3', tourism: '#d97706' };
const icon = (type: string, active = false) => L.divIcon({
  className: 'pin-wrap',
  html: `<span class="pin ${active ? 'active' : ''}" style="background:${COLORS[type] || '#0f766e'}"></span>`,
  iconSize: [22, 22], iconAnchor: [11, 22], popupAnchor: [0, -20],
});

function Fit({ points, center }: { points: [number, number][]; center?: { lat: number; lng: number } | null }) {
  const map = useMap();
  useEffect(() => {
    if (points.length > 1) map.fitBounds(L.latLngBounds(points).pad(0.15), { maxZoom: 14, animate: false });
    else if (points.length === 1) map.setView(points[0], 14, { animate: false });
    else if (center) map.setView([center.lat, center.lng], 12, { animate: false });
  }, [JSON.stringify(points), center?.lat, center?.lng]);
  return null;
}

export default function MapView({ items, center, height = 420, activeId, onSelect }: {
  items: any[]; center?: { lat: number; lng: number } | null; height?: number; activeId?: number | null; onSelect?: (id: number) => void;
}) {
  const { meta } = useApp();
  const pts = items.filter((i) => i.lat != null && i.lng != null);
  const points = pts.map((i) => [i.lat, i.lng] as [number, number]);
  const start: [number, number] = points[0] || (center ? [center.lat, center.lng] : [-27.5, 134]);
  return (
    <div className="map" style={{ height }}>
      <MapContainer center={start} zoom={points.length ? 12 : 4} scrollWheelZoom={false} style={{ height: '100%', width: '100%' }}>
        <TileLayer url={meta?.site.tileUrl || 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'} attribution='&copy; OpenStreetMap contributors' />
        <Fit points={points} center={center} />
        {center && <CircleMarker center={[center.lat, center.lng]} radius={6} pathOptions={{ color: '#111827', fillOpacity: 0.6 }} />}
        {pts.map((p) => (
          <Marker key={p.id} position={[p.lat, p.lng]} icon={icon(p.type, p.id === activeId)} eventHandlers={{ click: () => onSelect?.(p.id) }}>
            <Popup>
              <strong><Link to={`/p/${p.id}`}>{p.name}</Link></strong><br />
              <span>{p.specialty || meta?.types[p.type]?.label}</span><br />
              <span>{p.address}</span>
            </Popup>
          </Marker>
        ))}
      </MapContainer>
    </div>
  );
}

export function directionsUrl(p: any) {
  if (p.lat != null && p.lng != null) return `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}`;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(p.address || p.name)}`;
}
