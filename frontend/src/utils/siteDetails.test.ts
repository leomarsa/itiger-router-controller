import { afterEach, describe, expect, it, vi } from 'vitest';
import * as geocode from './geocode';
import { formatPhone, NOT_FOUND_NOTE, siteDetailsErrors, siteDetailsForm, siteDetailsPayload } from './siteDetails';

const empty = siteDetailsForm();
afterEach(() => vi.restoreAllMocks());

describe('siteDetails', () => {
  it('needs nothing filled in', async () => {
    expect(siteDetailsErrors(empty)).toEqual({});
    const { payload, note } = await siteDetailsPayload(empty, empty, true);
    expect(Object.values(payload)).toEqual([null, null, null, null, null, null]);
    expect(note).toBe('');
  });
  it('marks what is wrong, field by field', () => {
    const f = { ...empty, coords: '95, 10', whatsapp: '9999', email: 'maria@' };
    expect(Object.keys(siteDetailsErrors(f))).toEqual(['coords', 'whatsapp', 'email']);
    expect(siteDetailsErrors({ ...empty, coords: '-15.6010, -56.0974', whatsapp: '+55 (65) 99999-1234', email: 'm@x.com.br' })).toEqual({});
  });
  it('writes numbers as people do, and accepts them back', () => {
    expect(formatPhone('5565999991234')).toBe('+55 (65) 99999-1234');
    expect(formatPhone('556533221234')).toBe('+55 (65) 3322-1234');
    expect(formatPhone('12125551234')).toBe('+12125551234');
    expect(formatPhone(null)).toBe('');
  });
  it('looks up a new address only when there is no position', async () => {
    const look = vi.spyOn(geocode, 'geocodeAddress').mockResolvedValue({ lat: 1, lng: 2 });
    const typed = await siteDetailsPayload({ ...empty, address: 'Rua A', coords: '-15.6, -56.1' }, empty, true);
    expect(typed.payload).toMatchObject({ location_lat: -15.6, location_lng: -56.1 });
    await siteDetailsPayload({ ...empty, address: 'Rua A' }, empty, false);
    const saved = { ...empty, address: 'Rua A' };
    await siteDetailsPayload(saved, saved, true);
    expect(look).not.toHaveBeenCalled();
    expect((await siteDetailsPayload(saved, empty, true)).payload).toMatchObject({ location_lat: 1, location_lng: 2 });
  });
  it('saves an address that is not on the map, and says so', async () => {
    vi.spyOn(geocode, 'geocodeAddress').mockResolvedValue(null);
    const r = await siteDetailsPayload({ ...empty, address: 'Sítio' }, empty, true);
    expect(r).toMatchObject({ note: NOT_FOUND_NOTE, payload: { location_address: 'Sítio', location_lat: null } });
  });
});
