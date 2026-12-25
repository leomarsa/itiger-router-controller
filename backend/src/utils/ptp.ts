/**
 * Point-to-point radio links, from what each radio says about itself
 * (services/mikrotik/antennaAlignment.ts). A link is a radio in station mode
 * and the access point it is connected to; the station's MAC names it, since a
 * station has one access point at a time while an access point can have many
 * stations. Everything here is pure; services/ptpStore.ts keeps the result.
 */
import type { AlignmentPeer, AlignmentRadio } from '../services/mikrotik/antennaAlignment';

export type Side = 'ap' | 'station';

/** What one end last said of the link. */
export interface EndReading {
  at: string;
  /** Since when it has been connected, or not. */
  since: string;
  connected: boolean;
  signal_dbm: number | null;
  snr_db: number | null;
  tx_ccq: number | null;
  rx_ccq: number | null;
  tx_rate_mbps: number | null;
  rx_rate_mbps: number | null;
  signal_quality: number | null;
  distance_m: number | null;
  package: string;
  mode: string | null;
}

/** A radio of a managed device, by MAC. */
export interface KnownRadio { device_id: number; radio: string; mode: string | null }

export interface StoredLink {
  id: number;
  station_mac: string;
  ap_mac: string | null;
  ap_device_id: number | null;
  station_device_id: number | null;
  ap_radio: string | null;
  station_radio: string | null;
  ap_reading: EndReading | null;
  station_reading: EndReading | null;
  up: boolean;
}

/** One end's view of a link in one reading of a device. */
export interface Sighting {
  side: Side;
  station_mac: string;
  ap_mac: string | null;
  radio: string;
  ssid: string | null;
  package: string;
  mode: string | null;
  /** The other end as heard, or null while this end hears nobody. */
  peer: AlignmentPeer | null;
}

/** A reading older than this says nothing about now. */
export const FRESH_MS = 3 * 60_000;

export const isStation = (mode: string | null | undefined) => /^station/.test(mode ?? '');
const NOT_A_LINK = /^(sniff|alignment-only|nstreme-dual-slave|sniffer)/;

const freshlyConnected = (r: EndReading | null, now: number) => !!r?.connected && now - Date.parse(r.at) < FRESH_MS;

/**
 * Which end of a link a radio is. The wifi package leaves the mode out when it
 * comes from a shared configuration, so there the other end decides.
 */
function sideOf(radio: AlignmentRadio, peers: AlignmentPeer[], known: Map<string, KnownRadio>): Side | null {
  if (radio.mode !== null) return NOT_A_LINK.test(radio.mode) ? null : isStation(radio.mode) ? 'station' : 'ap';
  const other = peers.length === 1 ? known.get(peers[0]!.mac_address ?? '')?.mode : null;
  return other && !isStation(other) ? 'station' : 'ap';
}

/**
 * The links a device's radios are part of. An access point's phones and
 * laptops aren't links: a station counts when it is a managed device's radio,
 * is already a link, is on 60 GHz, or is alone on a radio meant for links.
 */
export function sightings(input: {
  deviceId: number; deviceType: string; radios: AlignmentRadio[]; links: StoredLink[]; known: Map<string, KnownRadio>;
}): Sighting[] {
  const { deviceId, deviceType, radios, links, known } = input;
  const out: Sighting[] = [];
  for (const radio of radios) {
    const own = radio.mac_address;
    if (!own) continue;
    const peers = radio.disabled ? [] : radio.peers.filter((p) => p.connected);
    // Nothing was read, which isn't the same as nobody there.
    if (radio.error && peers.length === 0) continue;
    const side = sideOf(radio, peers, known);
    if (!side) continue;
    const base = { side, radio: radio.name, ssid: radio.ssid, package: radio.package, mode: radio.mode };
    if (side === 'station') {
      const peer = peers[0] ?? null;
      // A station that never connected isn't a link yet.
      if (!peer && !links.some((l) => l.station_mac === own)) continue;
      out.push({ ...base, station_mac: own, ap_mac: peer?.mac_address ?? null, peer });
      continue;
    }
    const alone = peers.length === 1 && (deviceType === 'wisp' || radio.mode === 'bridge');
    const seen = new Set<string>();
    for (const peer of peers) {
      const mac = peer.mac_address;
      if (!mac || mac === own || seen.has(mac)) continue;
      const other = known.get(mac);
      const managed = !!other && other.device_id !== deviceId;
      if (!managed && !alone && radio.package !== 'w60g' && !links.some((l) => l.station_mac === mac)) continue;
      seen.add(mac);
      out.push({ ...base, station_mac: mac, ap_mac: own, peer });
    }
    for (const l of links) {
      if (l.ap_mac === own && !seen.has(l.station_mac)) out.push({ ...base, station_mac: l.station_mac, ap_mac: own, peer: null });
    }
  }
  return out;
}

export function readingFrom(s: Sighting, previous: EndReading | null, now: Date): EndReading {
  const connected = s.peer !== null;
  const at = now.toISOString();
  const p = s.peer;
  return {
    at, connected, since: previous && previous.connected === connected ? previous.since : at,
    signal_dbm: p?.signal_dbm ?? null, snr_db: p?.snr_db ?? null, tx_ccq: p?.tx_ccq ?? null, rx_ccq: p?.rx_ccq ?? null,
    tx_rate_mbps: p?.tx_rate_mbps ?? null, rx_rate_mbps: p?.rx_rate_mbps ?? null,
    signal_quality: p?.signal_quality ?? null, distance_m: p?.distance_m ?? null, package: s.package, mode: s.mode,
  };
}

/**
 * Whether an access point's sighting is about this link as it is now. One
 * keeps a station on its list for a while after it moved to another.
 */
export function apMayClaim(link: StoredLink, apMac: string, now: number): boolean {
  if (!link.ap_mac || link.ap_mac === apMac) return true;
  return !freshlyConnected(link.station_reading, now) && !freshlyConnected(link.ap_reading, now);
}

/**
 * Up or down after a reading. Down needs the other end not to say otherwise:
 * the two are read at different moments. `since` is when it changed.
 */
export function linkState(ends: { ap: EndReading | null; station: EndReading | null }, side: Side, wasUp: boolean, now: Date): { up: boolean; since: string } | null {
  const mine = ends[side];
  if (!mine) return null;
  if (mine.connected) return wasUp ? null : { up: true, since: now.toISOString() };
  if (!wasUp || freshlyConnected(ends[side === 'ap' ? 'station' : 'ap'], now.getTime())) return null;
  return { up: false, since: mine.since };
}

/** Median signal and usual transmit rate of each end, over the last week. */
export interface Usual { signal: number | null; rate: number | null }
export type UsualBySide = Partial<Record<Side, Usual>>;

/** dB lost against the usual signal; null without both. */
export const signalLoss = (usual: number | null | undefined, now: number | null | undefined) =>
  (usual == null || now == null ? null : Math.round((usual - now) * 10) / 10);

/** Percentage lost against the usual rate; null without both. */
export const rateLoss = (usual: number | null | undefined, now: number | null | undefined) =>
  (!usual || now == null ? null : Math.round((1 - now / usual) * 100));
