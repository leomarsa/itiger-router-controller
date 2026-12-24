import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { OSM_ATTRIBUTION, OSM_TILE_URL } from '../../utils/geocode';

/**
 * Click to put a site's or device's pin where it is (#362), for when the address can't
 * be found or isn't precise enough. Starts on the current pin, or the world.
 */
export default function PinPicker({ value, zoom, label, onPick, onZoom }: {
  value: { lat: number; lng: number } | null; zoom: number | null;
  onPick: (lat: number, lng: number) => void; onZoom?: (zoom: number) => void;
  /** Says what clicking does, for screen readers. */
  label: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.CircleMarker | null>(null);
  const onPickRef = useRef(onPick);
  onPickRef.current = onPick;
  const onZoomRef = useRef(onZoom);
  onZoomRef.current = onZoom;

  useEffect(() => {
    if (!containerRef.current) return;
    const map = L.map(containerRef.current, { scrollWheelZoom: true, worldCopyJump: true });
    L.tileLayer(OSM_TILE_URL, { attribution: OSM_ATTRIBUTION }).addTo(map);
    map.on('click', (e: L.LeafletMouseEvent) => onPickRef.current(e.latlng.lat, L.Util.wrapNum(e.latlng.lng, [-180, 180], true)));
    map.on('zoomend', () => onZoomRef.current?.(map.getZoom()));
    mapRef.current = map;
    if (value) map.setView([value.lat, value.lng], zoom ?? 13); else map.setView([20, 0], 2);
    return () => { map.remove(); mapRef.current = null; markerRef.current = null; };
    // The view is set once; later pins only move the marker.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const lat = value?.lat;
  const lng = value?.lng;
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (lat == null || lng == null) { markerRef.current?.remove(); markerRef.current = null; return; }
    if (markerRef.current) markerRef.current.setLatLng([lat, lng]);
    else markerRef.current = L.circleMarker([lat, lng], { radius: 9, color: '#fff', weight: 2, fillColor: '#3b82f6', fillOpacity: 0.9 }).addTo(map);
  }, [lat, lng]);

  return <div ref={containerRef} className="rounded-lg overflow-hidden border border-gray-200 dark:border-slate-700 cursor-crosshair"
    style={{ height: 260, isolation: 'isolate' }} aria-label={label} />;
}
