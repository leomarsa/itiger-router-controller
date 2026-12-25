import type { AlignmentPeer, AlignmentRadio } from '../../services/mikrotik/antennaAlignment';
import { apMayClaim, linkState, rateLoss, readingFrom, sightings, signalLoss, type EndReading, type KnownRadio, type StoredLink } from '../ptp';

const AP = '02:00:00:00:00:0A';
const ST = '02:00:00:00:00:0B';
const PHONE = '02:00:00:00:00:0C';
const peer = (mac: string | null, connected = true) => ({ mac_address: mac, connected, signal_dbm: -60 }) as AlignmentPeer;
const radio = (over: Partial<AlignmentRadio>): AlignmentRadio => ({
  key: 'wireless:wlan1', name: 'wlan1', mac_address: AP, package: 'wireless', mode: 'ap-bridge', ssid: 'enlace', disabled: false, peers: [], error: null, ...over });
const link = (over: Partial<StoredLink> = {}): StoredLink => ({
  id: 1, station_mac: ST, ap_mac: AP, ap_device_id: 1, station_device_id: 2, ap_radio: 'wlan1', station_radio: 'wlan1', ap_reading: null, station_reading: null, up: true, ...over });
const see = (r: AlignmentRadio, o: { type?: string; links?: StoredLink[]; known?: Record<string, KnownRadio> } = {}) =>
  sightings({ deviceId: 1, deviceType: o.type ?? 'wireless_ap', radios: [r], links: o.links ?? [], known: new Map(Object.entries(o.known ?? {})) })
    .map((s) => [s.side, s.ap_mac, s.station_mac, s.peer !== null]);

describe('which radios are links', () => {
  it('a station and whoever it is connected to', () => {
    const r = { mac_address: ST, mode: 'station-bridge' };
    expect(see(radio({ ...r, peers: [peer(AP)] }))).toEqual([['station', AP, ST, true]]);
    expect(see(radio({ ...r, peers: [peer(null)] }))).toEqual([['station', null, ST, true]]);
    expect(see(radio(r))).toEqual([]);
    expect(see(radio(r), { links: [link()] })).toEqual([['station', null, ST, false]]);
  });

  it("an access point's phones aren't links, a managed station among them is", () => {
    const r = radio({ peers: [peer(PHONE), peer(ST)] });
    expect(see(r)).toEqual([]);
    expect(see(r, { type: 'wisp' })).toEqual([]);
    expect(see(r, { known: { [ST]: { device_id: 2, radio: 'wlan1', mode: 'station-bridge' } } })).toEqual([['ap', AP, ST, true]]);
    // Itself, in a controller's list.
    expect(see(r, { known: { [ST]: { device_id: 1, radio: 'cap1', mode: 'ap' } } })).toEqual([]);
  });

  it('one station alone on a link radio, or any on 60 GHz', () => {
    expect(see(radio({ peers: [peer(ST)] }))).toEqual([]);
    expect(see(radio({ peers: [peer(ST)] }), { type: 'wisp' })).toHaveLength(1);
    expect(see(radio({ mode: 'bridge', peers: [peer(ST)] }))).toHaveLength(1);
    expect(see(radio({ package: 'w60g', peers: [peer(ST), peer(PHONE)] }))).toHaveLength(2);
  });

  it('reports a known link whose station is gone, but not when nothing could be read', () => {
    expect(see(radio({}), { links: [link()] })).toEqual([['ap', AP, ST, false]]);
    expect(see(radio({ disabled: true, peers: [peer(ST)] }), { links: [link()] })).toEqual([['ap', AP, ST, false]]);
    expect(see(radio({ error: 'no permission' }), { links: [link()] })).toEqual([]);
    expect(see(radio({ mode: 'sniff' }), { links: [link()] })).toEqual([]);
  });

  it('the wifi package without a mode: the other end tells', () => {
    const r = radio({ package: 'wifi', mode: null, mac_address: ST, peers: [peer(AP)] });
    expect(see(r, { known: { [AP]: { device_id: 2, radio: 'wifi1', mode: 'ap' } } })).toEqual([['station', AP, ST, true]]);
  });
});

describe('state of a link', () => {
  const now = new Date('2026-12-25T12:00:00Z');
  const reading = (connected: boolean, agoSec: number, sinceSec = agoSec): EndReading => ({
    ...readingFrom({ side: 'ap', station_mac: ST, ap_mac: AP, radio: 'wlan1', ssid: null, package: 'wireless', mode: 'bridge', peer: null }, null, now),
    connected, at: new Date(now.getTime() - agoSec * 1000).toISOString(), since: new Date(now.getTime() - sinceSec * 1000).toISOString() });

  it('goes down once the other end does not say otherwise, from when it was first seen down', () => {
    expect(linkState({ ap: reading(false, 0, 60), station: reading(true, 30) }, 'ap', true, now)).toBeNull();
    expect(linkState({ ap: reading(false, 0, 240), station: reading(true, 200) }, 'ap', true, now)).toEqual({ up: false, since: '2026-12-25T11:56:00.000Z' });
    expect(linkState({ ap: reading(false, 0), station: null }, 'ap', false, now)).toBeNull();
    expect(linkState({ ap: reading(true, 0), station: null }, 'ap', false, now)).toEqual({ up: true, since: now.toISOString() });
  });

  it('keeps since while nothing changes', () => {
    const s = { side: 'ap' as const, station_mac: ST, ap_mac: AP, radio: 'wlan1', ssid: null, package: 'wireless', mode: 'bridge', peer: peer(ST) };
    const before = reading(true, 60, 3600);
    expect(readingFrom(s, before, now).since).toBe(before.since);
    expect(readingFrom({ ...s, peer: null }, before, now).since).toBe(now.toISOString());
  });

  it('an old access point keeps no hold on a station that moved', () => {
    const l = link({ ap_mac: AP, station_reading: reading(true, 30) });
    expect(apMayClaim(l, AP, now.getTime())).toBe(true);
    expect(apMayClaim(l, PHONE, now.getTime())).toBe(false);
    expect(apMayClaim(link({ station_reading: reading(true, 400) }), PHONE, now.getTime())).toBe(true);
  });

  it('measures the loss against what is usual', () => {
    expect(signalLoss(-60, -70.2)).toBe(10.2);
    expect(signalLoss(null, -70)).toBeNull();
    expect(rateLoss(200, 50)).toBe(75);
    expect(rateLoss(0, 50)).toBeNull();
  });
});
