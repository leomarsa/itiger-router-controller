import { useMemo, useState } from 'react';
import { hasRadios } from '../utils/wireless';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Ticket, Wifi, Users, Globe, Power, Trash2, RefreshCw, Plus, Printer,
  CheckCircle, AlertTriangle, X, Clock, Database, ShieldCheck, ShieldAlert,
} from 'lucide-react';
import clsx from 'clsx';
import { guestWifiApi, devicesApi, type GuestSetup, type HotspotUser, type VoucherMode } from '../services/api';
import { useCanWrite, useIsAdminIn } from '../hooks/useCanWrite';
import HotspotSetup from '../components/hotspotKit/HotspotSetup';
import PortalEditor from '../components/guestPortal/PortalEditor';
import PortalRegistrations from '../components/guestPortal/PortalRegistrations';
import type { Device } from '../types';
import DevicePicker from '../components/common/DevicePicker';
import FastTrackNote from '../components/common/FastTrackNote';
import { useDateTimeFormat } from '../hooks/useDateTimeFormat';
import { cardsFor, limitLabel, poolSize, voucherState, type VoucherCard } from '../utils/vouchers';

type HS = Record<string, string>;

const errorText = (e: unknown, fallback: string): string =>
  (e as { response?: { data?: { error?: string } } })?.response?.data?.error || fallback;

function formatBytes(raw: string | number | undefined): string {
  const b = Number(raw ?? 0);
  if (!b) return '0 B';
  if (b < 1024) return `${b} B`;
  if (b < 1024 ** 2) return `${(b / 1024).toFixed(1)} KB`;
  if (b < 1024 ** 3) return `${(b / 1024 ** 2).toFixed(1)} MB`;
  return `${(b / 1024 ** 3).toFixed(2)} GB`;
}

// ─── Voucher print sheet ─────────────────────────────────────────────────────

/** HTML-escape a value for the print sheet. */
function esc(v: unknown): string {
  return String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/**
 * The network name and codes come from the router, so every value is escaped
 * and the sheet can't reach back into the manager (outside review U4). Before,
 * a hotspot or voucher named with markup could redirect the manager's tab, or
 * without the CSP run script in it.
 */
function printVouchers(vouchers: VoucherCard[], network: string) {
  const cards = vouchers.map(v => `
    <div class="card">
      <div class="net">📶 ${esc(network)}</div>
      <div class="code">${esc(v.code)}</div>
      <div class="meta">
        ${esc(v.limit)}${v.data ? ` · ${esc(v.data)}` : ''}
      </div>
      <div class="hint">Connect to WiFi, enter this code as username.<br/>Leave password blank.</div>
    </div>`).join('');
  const html = `<!doctype html><html><head><title>Guest WiFi Vouchers</title><style>
    body { font-family: -apple-system, system-ui, sans-serif; margin: 24px; }
    .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; }
    .card { border: 1.5px dashed #94a3b8; border-radius: 10px; padding: 14px; text-align: center; break-inside: avoid; }
    .net  { font-size: 12px; color: #475569; margin-bottom: 6px; }
    .code { font-size: 20px; font-weight: 700; letter-spacing: 1px; font-family: ui-monospace, monospace; }
    .meta { font-size: 11px; color: #64748b; margin-top: 6px; }
    .hint { font-size: 9.5px; color: #94a3b8; margin-top: 8px; line-height: 1.4; }
    @media print { body { margin: 8px; } }
  </style></head><body><div class="grid">${cards}</div></body></html>`;
  const w = window.open('', '_blank', 'width=900,height=700');
  if (!w) return;
  w.opener = null; // the sheet can't navigate or touch the manager's tab
  w.document.write(html);
  w.document.close();
  w.focus();
  w.print();
}

// ─── Setup wizard ─────────────────────────────────────────────────────────────

function SetupWizard({ deviceId, interfaces, isAP, others, onDone }: {
  deviceId: number;
  /** The other online routers and access points, to set up the same way. */
  others: Device[];
  interfaces: { name: string; type: string }[];
  isAP: boolean;
  onDone: () => void;
}) {
  const [mode, setMode] = useState<'ssid' | 'existing'>(isAP ? 'ssid' : 'existing');
  const [form, setForm] = useState({
    name: 'guest',
    ssid: 'Guest WiFi',
    passphrase: '',
    vlanId: '',
    interfaceName: interfaces[0]?.name ?? '',
    gatewayCidr: '10.5.50.1/24',
    poolRange: '10.5.50.10-10.5.50.254',
    dnsName: '',
    rateLimit: '10M/10M',
    masquerade: true,
    isolate: true,
  });
  const [also, setAlso] = useState<number[]>([]);
  const [rest, setRest] = useState<{ name: string; ok: boolean; text: string }[]>([]);
  const set = <K extends keyof typeof form>(k: K) => (v: typeof form[K]) => setForm(f => ({ ...f, [k]: v }));
  const [warnings, setWarnings] = useState<string[]>([]);

  const mutation = useMutation({
    meta: { inlineError: true },
    mutationFn: async () => {
      const setup: GuestSetup = {
        name: form.name,
        gatewayCidr: form.gatewayCidr,
        poolRange: form.poolRange,
        dnsName: form.dnsName || undefined,
        rateLimit: form.rateLimit || undefined,
        masquerade: form.masquerade,
        isolate: form.isolate,
        ...(mode === 'ssid'
          ? {
              ssid: { ssid: form.ssid, passphrase: form.passphrase || undefined },
              vlanId: form.vlanId ? parseInt(form.vlanId, 10) : undefined,
            }
          : { interfaceName: form.interfaceName }),
      };
      const first = await guestWifiApi.setup(deviceId, setup);
      // One router at a time, and one that fails doesn't stop the next.
      const results: typeof rest = [];
      for (const d of others.filter(o => also.includes(o.id))) {
        try {
          const r = await guestWifiApi.setup(d.id, { ...setup, skipIfConfigured: true });
          results.push({ name: d.name, ok: true, text: (r.data.warnings ?? []).join(' ') });
        } catch (e) {
          results.push({ name: d.name, ok: false, text: errorText(e, 'Setup failed') });
        }
        setRest([...results]);
      }
      return { warnings: first.data.warnings ?? [], results };
    },
    onSuccess: ({ warnings: w, results }) => {
      setWarnings(w);
      if (w.length === 0 && results.length === 0) onDone();
    },
  });

  // Done, but there is something to read first: warnings, or how the other routers went
  if (mutation.isSuccess && (warnings.length > 0 || rest.length > 0)) {
    return (
      <div className="card p-6 max-w-2xl">
        <div className="flex items-center gap-2 mb-3">
          <CheckCircle className="w-5 h-5 text-green-500" />
          <h2 className="text-base font-semibold text-gray-900 dark:text-white">Guest network created — review these</h2>
        </div>
        <div className="space-y-2 mb-4">
          {warnings.map((w, i) => (
            <div key={i} className="flex items-start gap-2 p-3 rounded-lg bg-amber-50 dark:bg-amber-900/20 text-xs text-amber-700 dark:text-amber-400">
              <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />{w}
            </div>
          ))}
          {rest.map(r => (
            <div key={r.name} className="flex items-start gap-2 text-sm text-gray-700 dark:text-slate-300">
              {r.ok ? <CheckCircle className="w-4 h-4 flex-shrink-0 mt-0.5 text-green-500" /> : <X className="w-4 h-4 flex-shrink-0 mt-0.5 text-red-500" />}
              <span><strong>{r.name}</strong>: {r.ok ? 'Guest network created' : 'Not set up'}{r.text && <span className="block text-xs text-gray-500 dark:text-slate-400">{r.text}</span>}</span>
            </div>
          ))}
        </div>
        <div className="flex justify-end">
          <button className="btn-primary" onClick={onDone}>Continue to Guest WiFi</button>
        </div>
      </div>
    );
  }

  return (
    <div className="card p-6 max-w-2xl">
      <div className="flex items-center gap-2 mb-1">
        <Ticket className="w-5 h-5 text-blue-500" />
        <h2 className="text-base font-semibold text-gray-900 dark:text-white">Set Up Guest WiFi</h2>
      </div>
      <p className="text-sm text-gray-500 dark:text-slate-400 mb-4">
        Builds the whole guest network in one pass: broadcasts a new guest SSID, isolates the traffic
        (VLAN or dedicated bridge), and stands up the captive portal — pool, DHCP, portal server, rate-limited guest profile, NAT.
      </p>

      {/* Mode toggle */}
      <div className="flex rounded-lg border border-gray-200 dark:border-slate-700 p-1 gap-1 w-fit mb-5">
        {isAP && (
          <button onClick={() => setMode('ssid')}
            className={clsx('px-3 py-1.5 rounded-md text-sm font-medium transition-colors',
              mode === 'ssid' ? 'bg-blue-600 text-white' : 'text-gray-600 dark:text-slate-300 hover:bg-gray-100 dark:hover:bg-slate-700')}>
            Create new guest SSID
          </button>
        )}
        <button onClick={() => setMode('existing')}
          className={clsx('px-3 py-1.5 rounded-md text-sm font-medium transition-colors',
            mode === 'existing' ? 'bg-blue-600 text-white' : 'text-gray-600 dark:text-slate-300 hover:bg-gray-100 dark:hover:bg-slate-700')}>
          Use existing interface
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {mode === 'ssid' ? (
          <>
            <div>
              <label className="label">Guest SSID</label>
              <input className="input" value={form.ssid} onChange={e => set('ssid')(e.target.value)} placeholder="Guest WiFi" maxLength={32} />
              <p className="text-xs text-gray-400 mt-1">A new virtual AP is created on every radio (2.4 + 5 GHz).</p>
            </div>
            <div>
              <label className="label">WiFi password (optional)</label>
              <input className="input font-mono" value={form.passphrase} onChange={e => set('passphrase')(e.target.value)} placeholder="empty = open network" />
              <p className="text-xs text-gray-400 mt-1">Open is typical for captive portals — the voucher is the gate.</p>
            </div>
            <div>
              <label className="label">Guest VLAN ID (recommended)</label>
              <input type="number" min={1} max={4094} className="input font-mono" value={form.vlanId} onChange={e => set('vlanId')(e.target.value)} placeholder="e.g. 50" />
              <p className="text-xs text-gray-400 mt-1">Tags guest traffic for firewall/isolation. Empty = dedicated guest bridge instead.</p>
            </div>
          </>
        ) : (
          <div>
            <label className="label">Interface</label>
            <select className="input" value={form.interfaceName} onChange={e => set('interfaceName')(e.target.value)}>
              {interfaces.map(i => <option key={i.name} value={i.name}>{i.name}{i.type ? ` (${i.type})` : ''}</option>)}
            </select>
            <p className="text-xs text-gray-400 mt-1">An existing guest bridge/VLAN/SSID interface. A port that is part of a bridge isn&apos;t listed: use the bridge.</p>
          </div>
        )}
        <div>
          <label className="label">Network name</label>
          <input className="input" value={form.name} onChange={e => set('name')(e.target.value)} placeholder="guest" />
          <p className="text-xs text-gray-400 mt-1">Names the hotspot, pool &amp; profiles (a–z, 0–9, dash).</p>
        </div>
        <div>
          <label className="label">Gateway address (CIDR)</label>
          <input className="input font-mono" value={form.gatewayCidr} onChange={e => set('gatewayCidr')(e.target.value)} placeholder="10.5.50.1/24" />
        </div>
        <div>
          <label className="label">DHCP pool range</label>
          <input className="input font-mono" value={form.poolRange} onChange={e => set('poolRange')(e.target.value)} placeholder="10.5.50.10-10.5.50.254" />
          {poolSize(form.poolRange) !== null && (
            <p className="text-xs text-gray-400 mt-1">{`${poolSize(form.poolRange)} addresses, one per connected device. Use a larger network for events.`}</p>
          )}
        </div>
        <div>
          <label className="label">Guest speed limit (rx/tx)</label>
          <input className="input font-mono" value={form.rateLimit} onChange={e => set('rateLimit')(e.target.value)} placeholder="10M/10M" />
          <p className="text-xs text-gray-400 mt-1">Per-guest cap. Leave empty for unlimited.</p>
        </div>
        <div>
          <label className="label">Portal DNS name (optional)</label>
          <input className="input font-mono" value={form.dnsName} onChange={e => set('dnsName')(e.target.value)} placeholder="wifi.guest" />
        </div>
      </div>

      <label className="mt-4 flex items-center gap-2 cursor-pointer text-sm text-gray-700 dark:text-slate-300">
        <input type="checkbox" className="w-4 h-4 rounded" checked={form.masquerade} onChange={e => set('masquerade')(e.target.checked)} />
        NAT guest traffic to the internet (adds a masquerade rule for the guest subnet)
      </label>
      <label className="mt-2 flex items-start gap-2 cursor-pointer text-sm text-gray-700 dark:text-slate-300">
        <input type="checkbox" className="w-4 h-4 mt-0.5 rounded" checked={form.isolate} onChange={e => set('isolate')(e.target.checked)} />
        <span>
          Keep guests off your network
          <span className="block text-xs text-gray-400">Adds firewall rules: guests reach the internet, but no private network and not the router itself.</span>
        </span>
      </label>

      {others.length > 0 && (
        <fieldset className="mt-4">
          <legend className="label">Set up the same way on other devices (optional)</legend>
          <div className="max-h-40 overflow-y-auto space-y-1">
            {others.map(o => (
              <label key={o.id} className="flex items-center gap-2 cursor-pointer text-sm text-gray-700 dark:text-slate-300">
                <input type="checkbox" className="w-4 h-4 rounded" checked={also.includes(o.id)}
                  onChange={e => setAlso(a => (e.target.checked ? [...a, o.id] : a.filter(x => x !== o.id)))} />
                {o.name}
              </label>
            ))}
          </div>
          <p className="text-xs text-gray-400 mt-1">One at a time, after this one. A device that already has a hotspot is left as it is, and each needs an interface with the same name.</p>
        </fieldset>
      )}

      {form.rateLimit && <div className="mt-4"><FastTrackNote deviceId={deviceId} /></div>}

      {mode === 'existing' && (
        <div className="mt-4 flex items-start gap-2 p-3 rounded-lg bg-amber-50 dark:bg-amber-900/20 text-xs text-amber-700 dark:text-amber-400">
          <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />
          <span>Pick a dedicated guest interface. Enabling a hotspot on your main LAN interface will put a captive portal in front of <em>every</em> client on it.</span>
        </div>
      )}

      {mutation.isError && (
        <p className="mt-3 text-sm text-red-500">
          {errorText(mutation.error, 'Setup failed')}
        </p>
      )}

      <div className="mt-5 flex justify-end">
        <button className="btn-primary flex items-center gap-2"
          disabled={mutation.isPending || (mode === 'ssid' ? !form.ssid.trim() : !form.interfaceName)}
          onClick={() => mutation.mutate()}>
          {mutation.isPending ? <RefreshCw className="w-4 h-4 animate-spin" /> : <CheckCircle className="w-4 h-4" />}
          {mutation.isPending ? 'Setting up…' : 'Create Guest Network'}
        </button>
      </div>
    </div>
  );
}

// ─── Voucher generator ───────────────────────────────────────────────────────

function VoucherGenerator({ deviceId, userProfiles, networkName, onCreated }: {
  deviceId: number;
  userProfiles: HS[];
  networkName: string;
  onCreated: () => void;
}) {
  const [count, setCount] = useState(10);
  const [durationHours, setDurationHours] = useState(24);
  const [dataCapMB, setDataCapMB] = useState(0);
  const [profile, setProfile] = useState(userProfiles.find(p => (p['name'] || '').includes('guest'))?.['name'] ?? userProfiles[0]?.['name'] ?? '');
  const [validity, setValidity] = useState<VoucherMode>('first_login');
  const [until, setUntil] = useState('');
  const { formatDateTime } = useDateTimeFormat();
  const [result, setResult] = useState<{ cards: VoucherCard[]; warning?: string } | null>(null);

  const mutation = useMutation({
    meta: { inlineError: true },
    mutationFn: () => guestWifiApi.createVouchers(deviceId, {
      count,
      durationHours: validity !== 'until' && durationHours > 0 ? durationHours : undefined,
      dataCapMB: dataCapMB > 0 ? dataCapMB : undefined,
      userProfile: profile || undefined,
      validity,
      // The date is typed in this browser's time zone.
      validUntil: validity === 'until' ? new Date(until).toISOString() : undefined,
    }),
    onSuccess: (r) => {
      const made = {
        voucher_mode: validity, voucher_seconds: Math.round(durationHours * 3600),
        voucher_expires_at: validity === 'until' ? new Date(until).toISOString() : null,
        'limit-uptime': validity === 'usage' && durationHours > 0 ? `${Math.round(durationHours * 3600)}s` : '',
        'limit-bytes-total': dataCapMB > 0 ? String(Math.round(dataCapMB * 1024 * 1024)) : '',
      };
      setResult({
        cards: cardsFor(r.data.codes.map(code => ({ ...made, name: code }) as unknown as HotspotUser), formatDateTime),
        warning: r.data.warning,
      });
      onCreated();
    },
  });
  const ready = validity === 'until' ? until !== '' : validity === 'usage' || durationHours > 0;

  return (
    <div className="card p-5">
      <div className="flex items-center gap-2 mb-4">
        <Plus className="w-4 h-4 text-green-500" />
        <h3 className="text-sm font-semibold text-gray-900 dark:text-white">Generate Vouchers</h3>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div>
          <label className="label">Count</label>
          <input type="number" min={1} max={500} className="input" value={count} onChange={e => setCount(Math.min(500, Math.max(1, parseInt(e.target.value) || 1)))} />
        </div>
        <div>
          <label className="label" htmlFor="voucher-validity">Ends</label>
          <select id="voucher-validity" className="input" value={validity} onChange={e => setValidity(e.target.value as VoucherMode)}>
            <option value="first_login">After the first login</option>
            <option value="usage">By time online</option>
            <option value="until">On a date (event)</option>
          </select>
        </div>
        {validity === 'until' ? (
          <div>
            <label className="label" htmlFor="voucher-until">Valid until</label>
            <input id="voucher-until" type="datetime-local" className="input" value={until} onChange={e => setUntil(e.target.value)} />
          </div>
        ) : (
          <div>
            <label className="label" htmlFor="voucher-hours">Hours</label>
            <input id="voucher-hours" type="number" min={0} className="input" step="any" value={durationHours} onChange={e => setDurationHours(parseFloat(e.target.value) || 0)} />
            {validity === 'usage' && <p className="text-[10px] text-gray-400 mt-0.5">0 = unlimited</p>}
          </div>
        )}
        <div>
          <label className="label">Data cap (MB)</label>
          <input type="number" min={0} className="input" step="any" value={dataCapMB} onChange={e => setDataCapMB(parseFloat(e.target.value) || 0)} />
          <p className="text-[10px] text-gray-400 mt-0.5">0 = unlimited</p>
        </div>
        <div>
          <label className="label">Speed profile</label>
          <select className="input" value={profile} onChange={e => setProfile(e.target.value)}>
            {userProfiles.map(p => (
              <option key={p['.id'] ?? p['name']} value={p['name']}>
                {p['name']}{p['rate-limit'] ? ` (${p['rate-limit']})` : ''}
              </option>
            ))}
          </select>
        </div>
      </div>
      {mutation.isError && (
        <p className="mt-3 text-sm text-red-500">
          {errorText(mutation.error, 'Failed to create vouchers')}
        </p>
      )}
      {validity !== 'usage' && (
        <p className="mt-3 text-xs text-gray-400">The manager ends these vouchers, checking once a minute. If it can&apos;t reach the router, the guest stays on until it can.</p>
      )}
      <div className="mt-4 flex justify-end">
        <button className="btn-primary flex items-center gap-2" disabled={mutation.isPending || !ready} onClick={() => mutation.mutate()}>
          {mutation.isPending ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Ticket className="w-4 h-4" />}
          {mutation.isPending ? 'Generating…' : `Generate ${count}`}
        </button>
      </div>

      {/* Result modal */}
      {result && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4" onClick={() => setResult(null)}>
          <div className="card w-full max-w-lg p-5" onClick={e => e.stopPropagation()}>
            <div className="flex items-center gap-2 mb-3">
              <CheckCircle className="w-5 h-5 text-green-500" />
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white">{result.cards.length} voucher{result.cards.length !== 1 ? 's' : ''} created</h3>
              <button className="ml-auto text-gray-400 hover:text-gray-600" onClick={() => setResult(null)}><X className="w-4 h-4" /></button>
            </div>
            {result.warning && <p className="mb-3 text-sm text-amber-600 dark:text-amber-400">{result.warning}</p>}
            <div className="grid grid-cols-3 gap-2 max-h-64 overflow-y-auto mb-4">
              {result.cards.map(({ code: c }) => (
                <div key={c} className="px-2 py-1.5 rounded bg-gray-100 dark:bg-slate-700 text-center font-mono text-sm text-gray-800 dark:text-slate-200">{c}</div>
              ))}
            </div>
            <div className="flex justify-end gap-2">
              <button className="btn-secondary" onClick={() => setResult(null)}>Close</button>
              <button className="btn-primary flex items-center gap-2"
                onClick={() => printVouchers(result.cards, networkName)}>
                <Printer className="w-4 h-4" />Print sheet
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Page ────────────────────────────────────────────────────────────────────

export default function GuestWifiPage() {
  const qc = useQueryClient();
  const canWrite = useCanWrite();
  const [deviceId, setDeviceId] = useState<number | ''>('');
  const [wgHost, setWgHost] = useState('');
  const [tab, setTab] = useState<'access' | 'page' | 'guests'>('access');
  const { formatDateTime } = useDateTimeFormat();

  const { data: devices = [] } = useQuery({
    queryKey: ['devices'],
    queryFn: () => devicesApi.list().then(r => r.data),
    staleTime: 60_000,
  });
  // Hotspots belong on the device that serves the guest network: an AP or the
  // gateway router. Switches (and 'other') aren't sensible portal hosts.
  const hosts = (devices as Device[]).filter(d => d.device_type === 'wireless_ap' || d.device_type === 'router');
  const online = hosts.filter(d => d.status === 'online');
  // The guests' page and what they registered stay reachable with the router offline.
  const choices = tab === 'access' ? online : hosts;
  const devId = (choices.find(d => d.id === deviceId) ?? choices[0])?.id ?? 0;
  const device = hosts.find(d => d.id === devId);
  const isOnline = device?.status === 'online';
  const isAdmin = useIsAdminIn(device?.site_id);

  const { data: overview, isLoading, isFetching } = useQuery({
    queryKey: ['guest-wifi-overview', devId],
    queryFn: () => guestWifiApi.overview(devId).then(r => r.data),
    enabled: devId > 0 && isOnline,
  });

  const hasServer = (overview?.servers?.length ?? 0) > 0;

  const { data: users = [] } = useQuery({
    queryKey: ['guest-wifi-users', devId],
    queryFn: () => guestWifiApi.users(devId).then(r => r.data),
    enabled: devId > 0 && hasServer,
  });
  const { data: active = [] } = useQuery({
    queryKey: ['guest-wifi-active', devId],
    queryFn: () => guestWifiApi.active(devId).then(r => r.data),
    enabled: devId > 0 && hasServer,
    refetchInterval: 30_000,
  });
  const { data: walledGarden = [] } = useQuery({
    queryKey: ['guest-wifi-wg', devId],
    queryFn: () => guestWifiApi.walledGarden(devId).then(r => r.data),
    enabled: devId > 0 && hasServer,
  });

  const invalidateAll = () => {
    qc.invalidateQueries({ queryKey: ['guest-wifi-overview', devId] });
    qc.invalidateQueries({ queryKey: ['guest-wifi-users', devId] });
    qc.invalidateQueries({ queryKey: ['guest-wifi-active', devId] });
    qc.invalidateQueries({ queryKey: ['guest-wifi-wg', devId] });
  };

  const toggleServer = useMutation({
    mutationFn: ({ id, disabled }: { id: string; disabled: boolean }) => guestWifiApi.setServerDisabled(devId, id, disabled),
    onSuccess: invalidateAll,
  });
  const isolation = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) => guestWifiApi.setIsolation(devId, id, enabled),
    onSuccess: invalidateAll,
  });
  const deleteUser = useMutation({ mutationFn: (id: string) => guestWifiApi.deleteUser(devId, id), onSuccess: invalidateAll });
  const kickGuest = useMutation({ mutationFn: (id: string) => guestWifiApi.disconnect(devId, id), onSuccess: invalidateAll });
  const addWg = useMutation({ mutationFn: (host: string) => guestWifiApi.addWalledGarden(devId, host), onSuccess: () => { setWgHost(''); invalidateAll(); } });
  const removeWg = useMutation({ mutationFn: (id: string) => guestWifiApi.removeWalledGarden(devId, id), onSuccess: invalidateAll });

  const vouchers = useMemo(() => users.filter(u => (u['comment'] || '').startsWith('voucher')), [users]);
  const printable = useMemo(() => (canWrite ? cardsFor(vouchers, formatDateTime) : []), [canWrite, vouchers, formatDateTime]);
  const networkName = overview?.servers?.[0]?.['name'] ?? 'Guest WiFi';

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-gray-900 dark:text-white">Guest WiFi</h1>
          <p className="text-sm text-gray-500 dark:text-slate-400 mt-0.5">
            Captive portal, vouchers, and guest session management (RouterOS Hotspot)
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <DevicePicker
            className="w-auto min-w-[16rem]" devices={choices} aria-label="Device"
            describe={(d) => (d.device_type === 'wireless_ap' ? 'AP' : hasRadios(d) ? 'Router with Wi-Fi' : 'Router')}
            value={devId ?? null}
            onChange={(id) => { if (id != null) setDeviceId(id); }}
          />
          {/* Every section, not just the overview: users, sessions and the walled garden too. */}
          <button className="btn-secondary flex items-center gap-2" onClick={() => invalidateAll()} disabled={isFetching}>
            <RefreshCw className={clsx('w-4 h-4', isFetching && 'animate-spin')} />Refresh
          </button>
        </div>
      </div>

      <div className="flex overflow-x-auto border-b border-gray-200 dark:border-slate-700" role="tablist">
        {([['access', 'Access and vouchers'], ['page', "Guests' page"], ...(isAdmin ? [['guests', 'Registrations']] : [])] as [typeof tab, string][]).map(([key, name]) => (
          <button key={key} role="tab" aria-selected={tab === key} onClick={() => setTab(key)}
            className={clsx('px-4 py-2.5 text-sm font-medium border-b-2 -mb-px whitespace-nowrap', tab === key
              ? 'border-blue-600 text-blue-600 dark:text-blue-400' : 'border-transparent text-gray-500 dark:text-slate-400 hover:text-gray-700 dark:hover:text-slate-200')}>{name}</button>
        ))}
      </div>

      {tab !== 'access' && devId === 0 ? (
        <div className="card p-10 text-center text-sm text-gray-400 dark:text-slate-500">No routers yet.</div>
      ) : tab === 'page' ? (
        <PortalEditor key={devId} deviceId={devId} canEdit={isAdmin} servers={isOnline ? (overview?.servers ?? []).map(s => s['name']) : []} />
      ) : tab === 'guests' && isAdmin ? (
        <PortalRegistrations key={devId} deviceId={devId} />
      ) : online.length === 0 ? (
        <div className="card p-10 text-center text-sm text-gray-400 dark:text-slate-500">No online devices.</div>
      ) : isLoading ? (
        <div className="card p-10 text-center text-sm text-gray-400 dark:text-slate-500">
          <RefreshCw className="w-4 h-4 animate-spin inline mr-2" />Loading hotspot state…
        </div>
      ) : !hasServer ? (
        canWrite
          ? <HotspotSetup key={devId} deviceId={devId} wired={!hasRadios(device!)} onDone={invalidateAll} onPage={() => { invalidateAll(); setTab('page'); }}><SetupWizard deviceId={devId} others={online.filter(d => d.id !== devId)} interfaces={overview?.interfaces ?? []}
              isAP={(() => { const d = online.find(x => x.id === devId); return !!d && hasRadios(d); })()} onDone={invalidateAll} /></HotspotSetup>
          : <div className="card p-10 text-center text-sm text-gray-400 dark:text-slate-500">No guest network configured on this device.</div>
      ) : (
        <>
          {/* A hotspot made before isolation existed keeps its rules until someone asks here. */}
          {overview!.servers.filter(s => s['isolated']).map(s => {
            const on = s['isolated'] === 'true';
            return (
              <div key={s['.id']} className={clsx('card p-4 flex flex-col sm:flex-row sm:items-center gap-3', !on && 'border-amber-300 dark:border-amber-700')}>
                {on ? <ShieldCheck className="w-5 h-5 flex-shrink-0 text-green-500" /> : <ShieldAlert className="w-5 h-5 flex-shrink-0 text-amber-500" />}
                <div className="text-sm text-gray-700 dark:text-slate-300">
                  <strong>{s['name']}</strong>: {on ? 'guests are kept off your network' : 'guests may reach your network'}
                  <p className="text-xs text-gray-500 dark:text-slate-400">
                    {on ? 'They reach the internet, but no private network and not the router itself.'
                      : 'This router has no isolation rules from the manager. Other rules of yours may already block guests.'}
                  </p>
                </div>
                {canWrite && (
                  <button className={clsx(on ? 'btn-secondary' : 'btn-primary', 'sm:ml-auto whitespace-nowrap')} disabled={isolation.isPending}
                    onClick={() => {
                      if (on && !window.confirm('Stop isolating guests? They may reach your network and the router.')) return;
                      isolation.mutate({ id: s['.id'], enabled: !on });
                    }}>
                    {on ? 'Stop isolating' : 'Isolate guests'}
                  </button>
                )}
              </div>
            );
          })}

          {/* Server status + KPIs */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {overview!.servers.map(s => {
              const disabled = s['disabled'] === 'true';
              return (
                <div key={s['.id']} className="card p-4 flex items-center gap-3">
                  <div className={clsx('p-2 rounded-lg', disabled ? 'bg-gray-100 dark:bg-slate-700' : 'bg-green-50 dark:bg-green-900/20')}>
                    <Wifi className={clsx('w-5 h-5', disabled ? 'text-gray-400' : 'text-green-600 dark:text-green-400')} />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-gray-900 dark:text-white truncate">{s['name']}</div>
                    <div className="text-xs text-gray-400 dark:text-slate-500 font-mono truncate">{s['interface']} · {disabled ? 'disabled' : 'running'}</div>
                  </div>
                  {canWrite && (
                    <button onClick={() => toggleServer.mutate({ id: s['.id'], disabled: !disabled })}
                      className={clsx('ml-auto p-1.5 rounded-lg transition-colors', disabled ? 'text-gray-400 hover:text-green-600' : 'text-green-500 hover:text-red-500')}
                      title={disabled ? 'Enable portal' : 'Disable portal'}>
                      <Power className="w-4 h-4" />
                    </button>
                  )}
                </div>
              );
            })}
            <div className="card p-4 flex items-center gap-3">
              <div className="p-2 rounded-lg bg-blue-50 dark:bg-blue-900/20"><Users className="w-5 h-5 text-blue-600 dark:text-blue-400" /></div>
              <div>
                <div className="text-2xl font-bold text-gray-900 dark:text-white">{active.length}</div>
                <div className="text-xs text-gray-500 dark:text-slate-400">Guests online</div>
                {overview!.maxActive !== null && overview!.maxActive !== undefined && (
                  <div className={clsx('text-xs', active.length >= overview!.maxActive * 0.9 ? 'text-red-500' : 'text-gray-400 dark:text-slate-500')}>{`The router's license allows ${overview!.maxActive}`}</div>
                )}
              </div>
            </div>
            <div className="card p-4 flex items-center gap-3">
              <div className="p-2 rounded-lg bg-violet-50 dark:bg-violet-900/20"><Ticket className="w-5 h-5 text-violet-600 dark:text-violet-400" /></div>
              <div>
                <div className="text-2xl font-bold text-gray-900 dark:text-white">{vouchers.length}</div>
                <div className="text-xs text-gray-500 dark:text-slate-400">Vouchers issued</div>
              </div>
            </div>
          </div>

          {/* Voucher generator */}
          {canWrite && (
            <VoucherGenerator deviceId={devId} userProfiles={overview!.userProfiles} networkName={networkName} onCreated={invalidateAll} />
          )}

          {/* Vouchers table */}
          <div className="card overflow-hidden">
            <div className="px-5 py-3 border-b border-gray-200 dark:border-slate-700 flex items-center gap-2">
              <Ticket className="w-4 h-4 text-violet-500" />
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white">Vouchers ({vouchers.length})</h3>
              {printable.length > 0 && (
                <button className="ml-auto text-xs text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1"
                  onClick={() => printVouchers(printable, networkName)}>
                  <Printer className="w-3.5 h-3.5" />{`Print unused (${printable.length})`}
                </button>
              )}
            </div>
            {vouchers.length === 0 ? (
              <div className="p-6 text-center text-sm text-gray-400 dark:text-slate-500">No vouchers yet — generate a batch above.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-800/40">
                      <th className="px-4 py-2.5 text-left text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase">Code</th>
                      <th className="px-4 py-2.5 text-left text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase">Profile</th>
                      <th className="px-4 py-2.5 text-left text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase">Time limit</th>
                      <th className="px-4 py-2.5 text-left text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase">Used</th>
                      <th className="px-4 py-2.5 text-left text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase">Data</th>
                      <th className="px-4 py-2.5 text-left text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase">Batch</th>
                      <th className="px-4 py-2.5 text-right text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-slate-700/50">
                    {vouchers.map((v, i) => {
                      const state = voucherState(v);
                      return (
                        <tr key={v['.id'] ?? i} className={clsx('hover:bg-blue-50/40 dark:hover:bg-slate-700/30', i % 2 === 0 ? 'bg-white dark:bg-slate-900/20' : 'bg-gray-50 dark:bg-slate-800/40')}>
                          <td className="px-4 py-2.5 font-mono font-semibold text-gray-900 dark:text-white">{v['name']}</td>
                          <td className="px-4 py-2.5 text-xs text-gray-500 dark:text-slate-400">{v['profile'] || 'default'}</td>
                          <td className="px-4 py-2.5 text-xs text-gray-500 dark:text-slate-400"><Clock className="w-3 h-3 inline mr-1" />{limitLabel(v, formatDateTime)}</td>
                          <td className="px-4 py-2.5 text-xs">
                            <span className={clsx('px-1.5 py-0.5 rounded-full font-medium', state === 'over' ? 'bg-gray-100 dark:bg-slate-700 text-gray-500 dark:text-slate-400'
                              : state === 'used' ? 'bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400' : 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400')}>
                              {state === 'over' ? 'expired' : state === 'used' ? `used ${v['uptime'] || ''}` : 'unused'}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 text-xs text-gray-500 dark:text-slate-400"><Database className="w-3 h-3 inline mr-1" />{v['limit-bytes-total'] ? formatBytes(v['limit-bytes-total']) : '∞'}</td>
                          <td className="px-4 py-2.5 text-xs text-gray-400 dark:text-slate-500">{(v['comment'] || '').replace('voucher ', '')}</td>
                          <td className="px-4 py-2.5 text-right">
                            {canWrite && (
                              <button onClick={() => { if (window.confirm(`Delete voucher ${v['name']}? A guest using it loses access.`)) deleteUser.mutate(v['.id']); }} className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-slate-700" title="Delete voucher">
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Active guests */}
          <div className="card overflow-hidden">
            <div className="px-5 py-3 border-b border-gray-200 dark:border-slate-700 flex items-center gap-2">
              <Users className="w-4 h-4 text-blue-500" />
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white">Guests online ({active.length})</h3>
            </div>
            {active.length === 0 ? (
              <div className="p-6 text-center text-sm text-gray-400 dark:text-slate-500">No guests connected right now.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-800/40">
                      <th className="px-4 py-2.5 text-left text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase">User / Code</th>
                      <th className="px-4 py-2.5 text-left text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase">IP</th>
                      <th className="px-4 py-2.5 text-left text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase">MAC</th>
                      <th className="px-4 py-2.5 text-left text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase">Session</th>
                      <th className="px-4 py-2.5 text-left text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase">Down / Up</th>
                      <th className="px-4 py-2.5 text-right text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-slate-700/50">
                    {active.map((a, i) => (
                      <tr key={a['.id'] ?? i} className={clsx('hover:bg-blue-50/40 dark:hover:bg-slate-700/30', i % 2 === 0 ? 'bg-white dark:bg-slate-900/20' : 'bg-gray-50 dark:bg-slate-800/40')}>
                        <td className="px-4 py-2.5 font-mono font-medium text-gray-900 dark:text-white">{a['user'] || '—'}</td>
                        <td className="px-4 py-2.5 font-mono text-xs text-gray-600 dark:text-slate-400">{a['address'] || '—'}</td>
                        <td className="px-4 py-2.5 font-mono text-xs text-gray-600 dark:text-slate-400">{a['mac-address'] || '—'}</td>
                        <td className="px-4 py-2.5 text-xs text-gray-500 dark:text-slate-400">{a['uptime'] || '—'}</td>
                        <td className="px-4 py-2.5 text-xs text-gray-500 dark:text-slate-400">{formatBytes(a['bytes-out'])} / {formatBytes(a['bytes-in'])}</td>
                        <td className="px-4 py-2.5 text-right">
                          {canWrite && (
                            <button onClick={() => kickGuest.mutate(a['.id'])} className="text-xs text-red-500 hover:text-red-600 hover:underline" title="Disconnect guest">
                              Disconnect
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Walled garden */}
          <div className="card overflow-hidden">
            <div className="px-5 py-3 border-b border-gray-200 dark:border-slate-700 flex items-center gap-2">
              <Globe className="w-4 h-4 text-emerald-500" />
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white">Walled Garden</h3>
              <span className="text-xs text-gray-400 dark:text-slate-500">sites reachable before login</span>
            </div>
            <div className="p-4 space-y-3">
              {canWrite && (
                <div className="flex gap-2">
                  <input className="input flex-1 font-mono" value={wgHost} onChange={e => setWgHost(e.target.value)}
                    placeholder="*.example.com" onKeyDown={e => { if (e.key === 'Enter' && wgHost.trim()) addWg.mutate(wgHost.trim()); }} />
                  <button className="btn-secondary flex items-center gap-1.5" disabled={!wgHost.trim() || addWg.isPending} onClick={() => addWg.mutate(wgHost.trim())}>
                    <Plus className="w-4 h-4" />Allow
                  </button>
                </div>
              )}
              {walledGarden.length === 0 ? (
                <p className="text-sm text-gray-400 dark:text-slate-500">No walled-garden entries.</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {walledGarden.map((w, i) => (
                    <span key={w['.id'] ?? i} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-900/20 text-emerald-700 dark:text-emerald-400 text-xs font-mono">
                      {w['dst-host'] || w['dst-address'] || '—'}
                      {canWrite && (
                        <button onClick={() => removeWg.mutate(w['.id'])} className="hover:text-red-500"><X className="w-3 h-3" /></button>
                      )}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
