import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { formatDistanceToNowStrict } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import clsx from 'clsx';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { ArrowRight, ChevronDown, ChevronLeft, MapPinOff, Maximize, MessageCircle, Search, X } from 'lucide-react';
import { devicesApi, metricsApi } from '../services/api';
import type { Device, ResourcePoint } from '../types';
import { useOsmMap } from '../hooks/useOsmMap';
import { useMapsEnabled } from '../hooks/useMapsEnabled';
import { useSocket } from '../hooks/useSocket';
import { useDateTimeFormat } from '../hooks/useDateTimeFormat';
import { displayState, STATE_COLOR, type DisplayState } from '../utils/deviceState';
import { escapeHtml } from '../utils/escapeHtml';
import { formatPhone } from '../utils/siteDetails';
import {
  clusterPins, geoCounts, GEO_STATE_NAMES, latestReading, matches, pinOf, positionOf, ringGradient, worstFirst,
  type GeoFilter, type GeoPin,
} from '../utils/geoPanel';
import { EN } from '../i18n/language';

const FILTERS: { id: GeoFilter; name: string; color?: string }[] = [
  { id: 'all', name: 'Todos' },
  { id: 'online', name: 'Online', color: STATE_COLOR.online },
  { id: 'degraded', name: 'Alerta', color: STATE_COLOR.degraded },
  { id: 'offline', name: 'Offline', color: STATE_COLOR.offline },
  { id: 'unknown', name: 'Sem leitura', color: STATE_COLOR.unknown },
];

/** Pins closer than this, in pixels, become one with a count. */
const CLUSTER_RADIUS = 40;
const DEVICE_ZOOM = 15;
/** Shown while no device has a position. */
const BRAZIL: L.LatLngTuple = [-14.2, -53.2];

// Leaflet draws its markers from HTML text, so the icons are written out (the
// shapes are Lucide's, as in the rest of the interface).
const ICON_SHAPES = new Map<string, string>([
  ['router', '<rect width="20" height="8" x="2" y="14" rx="2"/><path d="M6.01 18H6"/><path d="M10.01 18H10"/><path d="M15 10v4"/><path d="M17.84 7.17a4 4 0 0 0-5.66 0"/><path d="M20.66 4.34a8 8 0 0 0-11.31 0"/>'],
  ['switch', '<rect width="20" height="8" x="2" y="8" rx="2"/><path d="M6 12h.01"/><path d="M10 12h.01"/><path d="M14 12h.01"/><path d="M18 12h.01"/>'],
  ['wireless_ap', '<path d="M12 20h.01"/><path d="M2 8.82a15 15 0 0 1 20 0"/><path d="M5 12.859a10 10 0 0 1 14 0"/><path d="M8.5 16.429a5 5 0 0 1 7 0"/>'],
]);
ICON_SHAPES.set('wisp', ICON_SHAPES.get('wireless_ap')!);

function pinHtml(p: GeoPin): string {
  const shape = ICON_SHAPES.get(p.type) ?? ICON_SHAPES.get('router')!;
  return `<div class="geo-pin" data-state="${p.state}" style="--pin:${STATE_COLOR[p.state]}">` +
    `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${shape}</svg></div>`;
}

const since = (iso: string) => formatDistanceToNowStrict(new Date(iso), { locale: EN ? undefined : ptBR });

/** What the open card is about: a device, or the devices at one spot. */
type Selection = { ids: number[]; device: number | null; lat: number; lng: number };

export default function GeoPanelPage() {
  const queryClient = useQueryClient();
  const mapsEnabled = useMapsEnabled();
  const { formatTime } = useDateTimeFormat();
  const [filter, setFilter] = useState<GeoFilter>('all');
  const [search, setSearch] = useState('');
  const [listOpen, setListOpen] = useState(() => window.innerWidth >= 768);
  const [selection, setSelection] = useState<Selection | null>(null);

  const { data, isLoading, isError, dataUpdatedAt } = useQuery({
    queryKey: ['devices'],
    queryFn: () => devicesApi.list().then((r) => r.data),
    refetchInterval: 15_000,
  });

  // The server says when a poll changed a device; several at once make one read.
  const timer = useRef<number | null>(null);
  useEffect(() => () => { if (timer.current !== null) window.clearTimeout(timer.current); }, []);
  const refreshSoon = () => {
    if (timer.current !== null) return;
    timer.current = window.setTimeout(() => {
      timer.current = null;
      void queryClient.invalidateQueries({ queryKey: ['devices'] });
    }, 1_000);
  };
  useSocket({ 'device:updated': refreshSoon, 'device:status': refreshSoon });

  const devices = useMemo(() => worstFirst(data ?? []), [data]);
  const counts = geoCounts(devices);
  const shown = devices.filter((d) => matches(d, filter, search));
  const placed = shown.filter((d) => positionOf(d));
  const unplaced = shown.filter((d) => !positionOf(d));
  const anyPlaced = devices.some((d) => positionOf(d));

  // ── The map ──
  const containerRef = useRef<HTMLDivElement>(null);
  const map = useOsmMap(containerRef, mapsEnabled, {
    scrollWheelZoom: true, zoomControl: false, worldCopyJump: true, minZoom: 3, center: BRAZIL, zoom: 4,
  });
  const [zoom, setZoom] = useState(4);
  const [tilesFailed, setTilesFailed] = useState(false);

  useEffect(() => {
    if (!map) return;
    L.control.zoom({ position: 'bottomright', zoomInTitle: 'Aproximar', zoomOutTitle: 'Afastar' }).addTo(map);
    const onZoom = () => setZoom(map.getZoom());
    map.on('zoomend', onZoom);
    const failed = () => setTilesFailed(true);
    const loaded = () => setTilesFailed(false);
    map.eachLayer((l) => { if (l instanceof L.TileLayer) l.on('tileerror', failed).on('tileload', loaded); });
    // The sidebar and the window change the map's size.
    const seen = new ResizeObserver(() => map.invalidateSize());
    seen.observe(map.getContainer());
    return () => { seen.disconnect(); map.off('zoomend', onZoom); };
  }, [map]);

  // Pins are redrawn only when what they show changes, and the view is set only
  // when a device moves, so a refresh keeps the reader's pan and zoom.
  const pinsKey = JSON.stringify(placed.map(pinOf));
  const placesKey = JSON.stringify(devices.map((d) => [d.id, positionOf(d)] as const).filter(([, at]) => at).sort((a, b) => a[0] - b[0]));

  const showAll = useCallback((animate: boolean) => {
    if (!map) return;
    const at = (JSON.parse(placesKey) as [number, { lat: number; lng: number }][]).map(([, p]) => L.latLng(p.lat, p.lng));
    if (!at.length) return;
    const wide = map.getSize().x >= 720;
    map.fitBounds(L.latLngBounds(at), { paddingTopLeft: [wide ? 360 : 40, wide ? 60 : 170], paddingBottomRight: [60, 60], maxZoom: DEVICE_ZOOM, animate });
  }, [map, placesKey]);
  useEffect(() => { showAll(false); }, [showAll]);

  useEffect(() => {
    if (!map) return;
    const layer = L.layerGroup().addTo(map);
    const clusters = clusterPins(JSON.parse(pinsKey) as GeoPin[], (p) => map.project([p.lat, p.lng], zoom), CLUSTER_RADIUS);
    for (const c of clusters) {
      const [first] = c.pins;
      const single = c.pins.length === 1;
      const size = single ? 34 : 42;
      const label = single
        ? `${first!.name}: ${GEO_STATE_NAMES[first!.state]}`
        : `${c.pins.length} equipamentos`;
      const marker = L.marker([c.lat, c.lng], {
        icon: L.divIcon({
          className: '',
          html: single ? pinHtml(first!) : `<div class="geo-cluster" style="background:${ringGradient(c.pins, STATE_COLOR)}"><span>${c.pins.length}</span></div>`,
          iconSize: [size, size], iconAnchor: [size / 2, size / 2],
        }),
        // A device that is down stays on top of its neighbours.
        zIndexOffset: c.pins.some((p) => p.state === 'offline') ? 1000 : 0,
      }).addTo(layer);
      marker.bindTooltip(escapeHtml(label), { direction: 'top', offset: [0, -size / 2], className: 'geo-tip' });
      marker.getElement()?.setAttribute('aria-label', label);
      marker.on('click', () => {
        marker.closeTooltip();
        if (single || c.sameSpot) {
          setSelection({ ids: c.pins.map((p) => p.id), device: single ? first!.id : null, lat: c.lat, lng: c.lng });
        } else {
          map.flyToBounds(L.latLngBounds(c.pins.map((p) => L.latLng(p.lat, p.lng))), { padding: [90, 90], maxZoom: 18, duration: 0.6 });
        }
      });
    }
    return () => { layer.remove(); };
  }, [map, pinsKey, zoom]);

  // ── The card over a pin: Leaflet places it, React fills it ──
  const [cardHost] = useState(() => {
    const el = document.createElement('div');
    // A button that its own click removes is no longer inside the card when the
    // map looks, so the map took it for a click on itself and closed the card.
    el.addEventListener('click', (e) => e.stopPropagation());
    return el;
  });
  const at = selection && `${selection.lat},${selection.lng}`;
  useEffect(() => {
    if (!map || !at) return;
    const [lat, lng] = at.split(',').map(Number);
    const wide = map.getSize().x >= 720;
    const popup = L.popup({
      className: 'geo-popup', closeButton: false, minWidth: 272, maxWidth: 272, offset: [0, -14],
      autoPanPaddingTopLeft: [wide ? 350 : 12, wide ? 20 : 180], autoPanPaddingBottomRight: [20, 20],
    }).setLatLng([lat!, lng!]).setContent(cardHost).openOn(map);
    const gone = () => setSelection(null);
    popup.on('remove', gone);
    return () => { popup.off('remove', gone); popup.remove(); };
  }, [map, at, cardHost]);

  const goTo = (d: Device) => {
    const p = positionOf(d);
    if (!p || !map) return;
    setSelection(null);
    if (map.getSize().x < 720) setListOpen(false);
    map.once('moveend', () => setSelection({ ids: [d.id], device: d.id, ...p }));
    map.flyTo([p.lat, p.lng], Math.max(map.getZoom(), DEVICE_ZOOM), { duration: 0.8 });
  };

  const selected = selection?.device != null ? devices.find((d) => d.id === selection.device) : undefined;
  const group = selection ? devices.filter((d) => selection.ids.includes(d.id)) : [];

  return (
    <div className="geo-panel relative overflow-hidden -mx-[28px] -my-[22px]" style={{ height: 'calc(100% + 44px)', minHeight: 420 }}>
      {mapsEnabled && <div ref={containerRef} className="absolute inset-0" style={{ isolation: 'isolate' }} role="region" aria-label="Mapa dos equipamentos" />}

      <section className="geo-glass absolute left-3 right-3 top-3 md:right-auto md:left-4 md:top-4 md:w-[320px] flex flex-col max-h-[calc(100%-24px)] md:max-h-[calc(100%-32px)]">
        <header className="px-4 pt-3.5 pb-3">
          <div className="flex items-center justify-between gap-2">
            <h1 className="text-[15px] font-semibold text-ink">Painel GEO</h1>
            <span className="flex items-center gap-1.5 text-[11px] text-ink-3" role="status">
              <span className="w-1.5 h-1.5 rounded-full" style={{ background: isError ? 'var(--bad)' : 'var(--good)' }} />
              {isError ? 'Sem atualização' : dataUpdatedAt ? `Ao vivo, ${formatTime(new Date(dataUpdatedAt).toISOString())}` : 'Carregando…'}
            </span>
          </div>
          <div className="flex gap-1 mt-3" role="group" aria-label="Filtrar por status">
            {FILTERS.filter((f) => f.id !== 'unknown' || counts.unknown > 0 || filter === 'unknown').map((f) => (
              <button key={f.id} type="button" aria-pressed={filter === f.id} onClick={() => { setFilter(f.id); setSelection(null); }}
                className={clsx('flex-1 min-w-0 rounded-lg px-1 py-1.5 text-center transition-colors', filter === f.id ? 'bg-surface-3' : 'hover:bg-surface-2')}>
                <span className="block text-[17px] leading-tight font-semibold tabular-nums text-ink">{counts[f.id]}</span>
                <span className="flex items-center justify-center gap-1 text-[10.5px] text-ink-3 whitespace-nowrap">
                  {f.color && <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ background: f.color }} />}{f.name}
                </span>
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1.5 mt-2.5">
            <label className="relative flex-1">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-3" />
              <input value={search} onChange={(e) => setSearch(e.target.value)} onFocus={() => setListOpen(true)}
                placeholder="Buscar equipamento" aria-label="Buscar equipamento" className="input !py-1.5 !pl-8 !text-[13px]" />
            </label>
            <button type="button" onClick={() => setListOpen((o) => !o)} aria-expanded={listOpen} aria-label={listOpen ? 'Recolher lista' : 'Abrir lista'}
              className="p-2 rounded-lg text-ink-3 hover:bg-surface-2 hover:text-ink">
              <ChevronDown className={clsx('w-4 h-4 transition-transform', listOpen && 'rotate-180')} />
            </button>
          </div>
        </header>

        {listOpen && (
          <div className="overflow-y-auto border-t border-line-soft py-1.5">
            {placed.map((d) => (
              <button key={d.id} type="button" onClick={() => goTo(d)} disabled={!mapsEnabled}
                className={clsx('w-full flex items-center gap-2.5 px-4 py-2 text-left', selection?.device === d.id ? 'bg-surface-3' : 'hover:bg-surface-2')}>
                <DeviceLine device={d} />
              </button>
            ))}
            {unplaced.length > 0 && (
              <>
                <p className="flex items-center gap-1.5 px-4 pt-3 pb-1 text-[11px] text-ink-3">
                  <MapPinOff className="w-3 h-3" /> Sem coordenadas ({unplaced.length})
                </p>
                {unplaced.map((d) => (
                  <Link key={d.id} to={`/devices/${d.id}`} title="Abrir o equipamento para informar as coordenadas"
                    className="w-full flex items-center gap-2.5 px-4 py-2 hover:bg-surface-2">
                    <DeviceLine device={d} />
                  </Link>
                ))}
              </>
            )}
            {!shown.length && (
              <p className="px-4 py-4 text-center text-[13px] text-ink-3">
                {isLoading ? 'Carregando…' : isError && !data ? 'Não foi possível ler os equipamentos.' : devices.length ? 'Nenhum equipamento encontrado.' : 'Nenhum equipamento cadastrado.'}
              </p>
            )}
          </div>
        )}
      </section>

      {map && anyPlaced && (
        <button type="button" onClick={() => { setSelection(null); showAll(true); }} title="Ver todos" aria-label="Ver todos os equipamentos no mapa"
          className="geo-glass absolute right-[10px] bottom-[98px] w-[34px] h-[34px] !rounded-lg flex items-center justify-center text-ink-2 hover:text-ink">
          <Maximize className="w-4 h-4" />
        </button>
      )}

      {!mapsEnabled ? (
        <Notice>O mapa está desligado. Ligue os mapas em <Link to="/settings" className="text-accent underline">Configurações</Link> para ver os equipamentos aqui.</Notice>
      ) : data && devices.length > 0 && !anyPlaced ? (
        <Notice>Nenhum equipamento tem coordenadas ainda. Abra um equipamento e preencha a posição em Dados físicos.</Notice>
      ) : tilesFailed ? (
        <Notice>O desenho do mapa não carregou. Este computador precisa de acesso à internet (OpenStreetMap). As posições e os status continuam corretos.</Notice>
      ) : null}

      {selection && createPortal(
        selected
          ? <DeviceCard key={selected.id} device={selected} onClose={() => setSelection(null)}
              onBack={selection.ids.length > 1 ? () => setSelection({ ...selection, device: null }) : undefined} />
          : (
            <div>
              <CardHeader title={`${group.length} equipamentos neste local`} onClose={() => setSelection(null)} />
              <div className="max-h-[240px] overflow-y-auto -mx-4 mt-1.5">
                {group.map((d) => (
                  <button key={d.id} type="button" onClick={() => setSelection({ ...selection, device: d.id })}
                    className="w-full flex items-center gap-2.5 px-4 py-2 text-left hover:bg-surface-2">
                    <DeviceLine device={d} />
                  </button>
                ))}
              </div>
            </div>
          ),
        cardHost,
      )}
    </div>
  );
}

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <div className="geo-glass absolute bottom-8 left-3 right-14 md:left-[352px] md:right-16 md:max-w-md md:mx-auto px-4 py-3 text-[13px] text-ink-2" role="status">
      {children}
    </div>
  );
}

function StateDot({ state }: { state: DisplayState }) {
  return <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ background: STATE_COLOR[state] }} />;
}

function DeviceLine({ device }: { device: Device }) {
  const state = displayState(device);
  return (
    <>
      <StateDot state={state} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-medium text-ink">{device.name}</span>
        <span className="block truncate text-[11.5px] text-ink-3">{device.effective_location?.address || device.ip_address}</span>
      </span>
      {state !== 'online' && <span className="text-[11px] text-ink-3 whitespace-nowrap">{GEO_STATE_NAMES[state]}</span>}
    </>
  );
}

function CardHeader({ title, onClose, onBack }: { title: string; onClose: () => void; onBack?: () => void }) {
  return (
    <div className="flex items-center gap-1.5">
      {onBack && <button type="button" onClick={onBack} aria-label="Voltar" className="-ml-1.5 p-0.5 text-ink-3 hover:text-ink"><ChevronLeft className="w-4 h-4" /></button>}
      <h2 className="flex-1 min-w-0 truncate text-[14px] font-semibold text-ink" title={title}>{title}</h2>
      <button type="button" onClick={onClose} aria-label="Fechar" className="-mr-1 p-0.5 text-ink-3 hover:text-ink"><X className="w-4 h-4" /></button>
    </div>
  );
}

function Row({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-ink-3 flex-shrink-0">{name}</dt>
      <dd className="text-ink text-right min-w-0 break-words">{children}</dd>
    </div>
  );
}

function Meter({ name, value }: { name: string; value: number | null | undefined }) {
  return (
    <div className="flex-1">
      <div className="flex justify-between text-[11.5px]">
        <span className="text-ink-3">{name}</span>
        <span className="text-ink tabular-nums">{value == null ? '–' : `${value}%`}</span>
      </div>
      <div className="h-1 mt-1 rounded-full bg-surface-3 overflow-hidden">
        <div className="h-full rounded-full" style={{ width: `${Math.min(100, value ?? 0)}%`, background: (value ?? 0) >= 90 ? 'var(--bad)' : 'var(--accent)' }} />
      </div>
    </div>
  );
}

function DeviceCard({ device: d, onClose, onBack }: { device: Device; onClose: () => void; onBack?: () => void }) {
  const state = displayState(d);
  const online = d.status === 'online';
  const { data: reading } = useQuery({
    queryKey: ['geo-reading', d.id],
    queryFn: () => metricsApi.deviceResources(d.id, '1h').then((r) => latestReading(r.data as ResourcePoint[], Date.now())),
    enabled: online,
    refetchInterval: 30_000,
  });
  const problems = d.health_issues?.issues ?? [];
  const version = d.ros_version || d.firmware_version;
  return (
    <div>
      <CardHeader title={d.name} onClose={onClose} onBack={onBack} />
      <p className="flex items-center gap-1.5 mt-1 text-[12px] text-ink-2">
        <StateDot state={state} />
        {GEO_STATE_NAMES[state]}
        {!online && d.last_seen && ` há ${since(d.last_seen)}`}
        {online && d.boot_at && `, ligado há ${since(d.boot_at)}`}
      </p>
      {state === 'degraded' && problems.map((p) => (
        <p key={p.item} className="mt-2 rounded-md px-2.5 py-1.5 text-[12px]" style={{ background: 'var(--warn-bg)', color: 'var(--warn)' }}>{p.message}</p>
      ))}
      {online && (
        <div className="flex gap-4 mt-3">
          <Meter name="CPU" value={reading?.cpu} />
          <Meter name="Memória" value={reading?.memory} />
        </div>
      )}
      <dl className="mt-3 pt-3 border-t border-line-soft space-y-1.5 text-[12px]">
        <Row name="IP"><span className="mono">{d.ip_address}</span></Row>
        {d.model && <Row name="Modelo">{d.model}</Row>}
        {version && <Row name="RouterOS">{version}</Row>}
        {d.effective_location?.address && <Row name="Endereço">{d.effective_location.address}</Row>}
        {d.effective_location?.source === 'site' && <Row name="Posição">Usando a do site</Row>}
        {d.contact_name && <Row name="Contato">{d.contact_name}</Row>}
        {d.contact_whatsapp && (
          <Row name="WhatsApp">
            <a href={`https://wa.me/${d.contact_whatsapp}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1">
              <MessageCircle className="w-3 h-3" />{formatPhone(d.contact_whatsapp)}
            </a>
          </Row>
        )}
      </dl>
      <Link to={`/devices/${d.id}`} className="flex items-center justify-center gap-1.5 mt-3.5 py-2 rounded-lg bg-surface-2 hover:bg-surface-3 text-[12.5px] font-medium">
        Abrir equipamento <ArrowRight className="w-3.5 h-3.5" />
      </Link>
    </div>
  );
}
