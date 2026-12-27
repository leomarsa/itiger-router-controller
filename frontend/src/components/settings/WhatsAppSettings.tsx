import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle, Check, FileText, History, Link2, MapPin, Pencil, Plus, QrCode, RefreshCw, RotateCcw, Send, Trash2, Users, type LucideIcon,
} from 'lucide-react';
import clsx from 'clsx';
import { settingsApi, siteGroupsApi, sitesApi, whatsappApi, type WhatsAppRecipient, type WhatsAppSettingsData } from '../../services/api';
import { useDateTimeFormat } from '../../hooks/useDateTimeFormat';
import { followed, reachOf, type Account } from './recipientSites';
import { EN } from '../../i18n/language';

const errorText = (e: unknown, fallback: string) =>
  (e as { response?: { data?: { error?: string } } })?.response?.data?.error ?? fallback;

export function Failure({ error, children }: { error?: unknown; children?: ReactNode }) {
  return (
    <p role="alert" className="text-xs text-red-600 dark:text-red-400 flex items-start gap-1.5">
      <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0 mt-px" /><span>{children ?? errorText(error, 'Something went wrong. Try again.')}</span>
    </p>
  );
}

export function Section({ icon: Icon, title, hint, action, children }: {
  icon: LucideIcon; title: string; hint: string; action?: ReactNode; children: ReactNode;
}) {
  return (
    <section className="card overflow-hidden">
      <div className="px-5 py-3 border-b border-gray-200 dark:border-slate-700 flex items-center gap-2">
        <Icon className="w-4 h-4 text-green-600 flex-shrink-0" />
        <h3 className="text-sm font-semibold text-gray-900 dark:text-white">{title}</h3>
        <span className="text-xs text-gray-400 dark:text-slate-500 hidden sm:inline">{hint}</span>
        <div className="ml-auto">{action}</div>
      </div>
      <div className="p-5 space-y-4">{children}</div>
    </section>
  );
}

/** Saves part of the settings; the server keeps what isn't sent. */
function useSave(onDone?: () => void) {
  const qc = useQueryClient();
  return useMutation({
    meta: { inlineError: true },
    mutationFn: (data: Parameters<typeof whatsappApi.save>[0]) => whatsappApi.save(data),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['whatsapp'] });
      onDone?.();
    },
  });
}

// ─── Connection ──────────────────────────────────────────────────────────────

function StatusLine({ isAdmin }: { isAdmin: boolean }) {
  const qc = useQueryClient();
  const [pairing, setPairing] = useState(false);
  const { data: status, isFetching, refetch, isError } = useQuery({
    queryKey: ['whatsapp', 'status'],
    queryFn: () => whatsappApi.status().then((r) => r.data),
    refetchInterval: (q) => (pairing && q.state.data?.state !== 'open' ? 4_000 : 60_000),
  });
  const open = status?.state === 'open';
  const { data: qr, isFetching: qrLoading, error: qrError } = useQuery({
    queryKey: ['whatsapp', 'qr'],
    queryFn: () => whatsappApi.connect().then((r) => r.data.qr),
    // WhatsApp replaces the code about every 20 seconds.
    enabled: pairing && !open, refetchInterval: 15_000, gcTime: 0, retry: false,
  });
  const color = open ? 'bg-green-500' : status?.state === 'connecting' ? 'bg-amber-500' : status ? 'bg-red-500' : 'bg-gray-400';

  return (
    <div className="rounded-lg border border-gray-200 dark:border-slate-700 p-3 space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className={clsx('w-2.5 h-2.5 rounded-full flex-shrink-0', color)} />
        <span className="font-medium text-gray-900 dark:text-white">
          {open ? 'Connected to WhatsApp' : status?.state === 'connecting' ? 'Waiting for the phone' : status?.state === 'close' ? 'Phone disconnected' : status || isError ? 'Could not reach the Evolution API' : 'Checking the connection…'}
        </span>
        {open && (status.profile || status.number) && (
          <span className="text-gray-500 dark:text-slate-400">{[status.profile, status.number && `+${status.number}`].filter(Boolean).join(' · ')}</span>
        )}
        <div className="ml-auto flex items-center gap-2">
          {isAdmin && (status?.state === 'close' || status?.state === 'connecting') && !pairing && (
            <button type="button" className="btn-secondary text-xs flex items-center gap-1.5" onClick={() => setPairing(true)}><QrCode className="w-3.5 h-3.5" />Connect phone</button>
          )}
          <button type="button" className="p-1.5 text-gray-400 hover:text-blue-600" title="Check again" onClick={() => { void refetch(); void qc.invalidateQueries({ queryKey: ['whatsapp', 'qr'] }); }}>
            <RefreshCw className={clsx('w-4 h-4', isFetching && 'animate-spin')} />
          </button>
        </div>
      </div>
      {status?.error && <Failure>{status.error}</Failure>}
      {pairing && !open && (
        <div className="flex flex-wrap items-center gap-4">
          {qr ? <img src={qr} alt="QR code to connect WhatsApp" className="w-52 h-52 rounded bg-white p-2" />
            : <div className="w-52 h-52 rounded bg-gray-100 dark:bg-slate-700 flex items-center justify-center text-xs text-gray-500 dark:text-slate-400 text-center p-4">{qrLoading ? 'Asking for the QR code…' : 'No QR code yet. A new one is asked for every 15 seconds.'}</div>}
          <div className="text-sm text-gray-600 dark:text-slate-300 space-y-2 max-w-xs">
            <p>On the phone, open WhatsApp, then Linked devices, then Link a device, and point it at this code.</p>
            {qrError && <Failure error={qrError} />}
            <button type="button" className="btn-secondary text-xs" onClick={() => setPairing(false)}>Close</button>
          </div>
        </div>
      )}
    </div>
  );
}

function ConnectionSection({ data, isAdmin }: { data: WhatsAppSettingsData; isAdmin: boolean }) {
  const qc = useQueryClient();
  const saved = { server_url: data.server_url, instance: data.instance, api_key: data.api_key };
  const [form, setForm] = useState(saved);
  const save = useSave();
  const toggle = useSave();
  const remove = useMutation({ mutationFn: () => whatsappApi.remove(), onSuccess: () => qc.invalidateQueries({ queryKey: ['whatsapp'] }) });
  const dirty = form.server_url !== saved.server_url || form.instance !== saved.instance || form.api_key !== saved.api_key;
  const filled = !!form.server_url.trim() && !!form.instance.trim() && !!form.api_key.trim();

  return (
    <Section icon={Link2} title="Connection" hint="your Evolution API server" action={data.configured && (
      <label className="flex items-center gap-2 text-xs text-gray-600 dark:text-slate-300">
        <input type="checkbox" className="rounded" checked={data.enabled} disabled={!isAdmin || toggle.isPending} onChange={(e) => toggle.mutate({ enabled: e.target.checked })} />
        <span>Send alerts</span>
      </label>
    )}>
      {data.configured && <StatusLine isAdmin={isAdmin} />}
      <fieldset disabled={!isAdmin} className="space-y-3 min-w-0">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="wa-server">Server URL</label>
            <input id="wa-server" className="input w-full font-mono text-sm" value={form.server_url} onChange={(e) => setForm({ ...form, server_url: e.target.value })} placeholder="https://evolution.example.com" />
          </div>
          <div>
            <label className="label" htmlFor="wa-instance">Instance name</label>
            <input id="wa-instance" className="input w-full font-mono text-sm" value={form.instance} onChange={(e) => setForm({ ...form, instance: e.target.value })} />
          </div>
        </div>
        <div>
          <label className="label" htmlFor="wa-key">API key</label>
          <input id="wa-key" type="password" autoComplete="new-password" className="input w-full font-mono text-sm" value={form.api_key} onChange={(e) => setForm({ ...form, api_key: e.target.value })} />
          <p className="mt-1 text-xs text-gray-500 dark:text-slate-400">The instance&apos;s own key is enough. It is stored encrypted.</p>
        </div>
        {(save.error || toggle.error) && <Failure error={save.error ?? toggle.error} />}
        <div className="flex items-center gap-2">
          {data.configured && (
            <button type="button" className="p-1.5 text-gray-400 hover:text-red-600" title="Remove WhatsApp" onClick={() => { if (confirm('Remove WhatsApp? The connection, recipients and messages set here are deleted.')) remove.mutate(); }}><Trash2 className="w-4 h-4" /></button>
          )}
          <button type="button" className="btn-primary ml-auto" disabled={!dirty || !filled || save.isPending} onClick={() => save.mutate(form)}>{save.isPending ? 'Saving…' : 'Save connection'}</button>
        </div>
      </fieldset>
    </Section>
  );
}

// ─── Recipients ──────────────────────────────────────────────────────────────

/** What tells one recipient from another; an account may have no number. */
const recipientKey = (r: WhatsAppRecipient) => (r.user_id ? `user-${r.user_id}` : r.number);

const useSites = () => useQuery({ queryKey: ['sites'], queryFn: () => sitesApi.list().then((r) => r.data) }).data;

function SiteChooser({ value, reach, onChange }: {
  value: number[] | null; reach: number[] | null; onChange: (v: number[] | null) => void;
}) {
  const sites = (useSites() ?? []).filter((s) => reach === null || reach.includes(s.id));
  return (
    <fieldset className="min-w-0">
      <legend className="label">Recebe alertas de</legend>
      <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-gray-900 dark:text-white">
        <label className="flex items-center gap-2 cursor-pointer">
          <input type="radio" checked={value === null} onChange={() => onChange(null)} />
          <span>{reach === null ? 'Todos os sites, inclusive os novos' : 'Todos os sites a que o usuário tem acesso'}</span>
        </label>
        <label className="flex items-center gap-2 cursor-pointer">
          <input type="radio" checked={value !== null} onChange={() => onChange(value ?? [])} /> Só os sites marcados
        </label>
      </div>
      {value !== null && (
        <div className="mt-2 max-h-52 overflow-y-auto rounded-lg border border-gray-200 dark:border-slate-700 divide-y divide-gray-100 dark:divide-slate-700/50">
          {sites.map((s) => (
            <label key={s.id} className="flex items-center gap-2 px-3 py-1.5 text-sm cursor-pointer text-gray-900 dark:text-white hover:bg-gray-50 dark:hover:bg-slate-700/30">
              <input type="checkbox" checked={value.includes(s.id)} onChange={() => onChange(value.includes(s.id) ? value.filter((x) => x !== s.id) : [...value, s.id])} />
              <span className="min-w-0 truncate">{s.name}</span>
            </label>
          ))}
        </div>
      )}
      {value !== null && !sites.some((s) => value.includes(s.id)) && <p className="text-xs text-amber-600 mt-1">Marque pelo menos um site.</p>}
      {(value !== null || reach !== null) && <p className="mt-1 text-xs text-gray-500 dark:text-slate-400">Avisos gerais do sistema, como falha no backup do painel, só vão para quem recebe de todos os sites.</p>}
    </fieldset>
  );
}

function RecipientForm({ initial, others, onClose }: {
  initial?: WhatsAppRecipient; others: WhatsAppRecipient[]; onClose: () => void;
}) {
  const [form, setForm] = useState<WhatsAppRecipient>(initial ?? { name: '', number: '', enabled: true, site_ids: null });
  const [account, setAccount] = useState(initial?.user_id !== undefined);
  const [picking, setPicking] = useState(false);
  const save = useSave(onClose);
  const sites = useSites() ?? [];
  const { data: groupsOfSites } = useQuery({ queryKey: ['site-groups'], queryFn: () => siteGroupsApi.list().then((r) => r.data) });
  const { data: users = [] } = useQuery({ queryKey: ['settings-users'], queryFn: () => settingsApi.getUsers().then((r) => r.data as Account[]) });
  const groups = useQuery({
    queryKey: ['whatsapp', 'groups'], queryFn: () => whatsappApi.groups().then((r) => r.data),
    enabled: picking, staleTime: 5 * 60_000, retry: false,
  });
  const chosen = account ? users.find((u) => u.id === form.user_id) : undefined;
  const reach = reachOf(chosen, groupsOfSites ?? []);
  const taken = new Set(others.flatMap((r) => (r === initial ? [] : r.user_id ?? [])));
  const ready = (account ? !!chosen?.whatsapp && !!groupsOfSites : !!form.number.trim())
    && (form.site_ids === null || (followed(form.site_ids, reach, sites)?.length ?? 0) > 0);
  const switchTo = (toAccount: boolean) => {
    if (toAccount === account) return;
    setAccount(toAccount);
    setPicking(false);
    setForm({ name: '', number: '', enabled: form.enabled, site_ids: form.site_ids });
  };
  const store = () => {
    // Leaves out ticked sites that were deleted or that this account can't see.
    const site_ids = form.site_ids && (followed(form.site_ids, reach, sites) ?? []).map((s) => s.id);
    const next = { ...form, site_ids };
    save.mutate({ recipients: initial ? others.map((r) => (r === initial ? next : r)) : [...others, next] });
  };

  return (
    <div className="rounded-lg border border-dashed border-gray-300 dark:border-slate-600 p-3 space-y-3">
      <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-gray-900 dark:text-white">
        <label className="flex items-center gap-2 cursor-pointer"><input type="radio" checked={account} onChange={() => switchTo(true)} /> Usuário cadastrado</label>
        <label className="flex items-center gap-2 cursor-pointer"><input type="radio" checked={!account} onChange={() => switchTo(false)} /> Contato avulso ou grupo</label>
      </div>
      {account ? (
        <div>
          <label className="label" htmlFor="wa-user">Usuário</label>
          <select id="wa-user" className="input w-full sm:w-96" value={form.user_id ?? ''} onChange={(e) => setForm({ ...form, user_id: Number(e.target.value) || undefined })}>
            <option value="">Escolha um usuário</option>
            {users.filter((u) => !taken.has(u.id)).map((u) => (
              <option key={u.id} value={u.id} disabled={!u.whatsapp}>{u.whatsapp ? `${u.username} · +${u.whatsapp}` : `${u.username} (sem WhatsApp no cadastro)`}</option>
            ))}
          </select>
          <p className="mt-1 text-xs text-gray-500 dark:text-slate-400">O número vem do cadastro do usuário e acompanha as mudanças feitas lá.{' '}
            <Link className="text-blue-600 dark:text-blue-400 underline" to="/settings?tab=users">Abrir usuários</Link>
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="wa-name">Name</label>
            <input id="wa-name" className="input w-full" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          <div>
            <label className="label" htmlFor="wa-number">WhatsApp number</label>
            <input id="wa-number" className="input w-full" value={form.number} onChange={(e) => setForm({ ...form, number: e.target.value })} placeholder="65 99999-1234" />
            <p className="mt-1 text-xs text-gray-500 dark:text-slate-400">Outside Brazil, start with + and the country code.{' '}
              <button type="button" className="text-blue-600 dark:text-blue-400 underline" onClick={() => setPicking(true)}>Choose a group</button>
            </p>
          </div>
        </div>
      )}
      {picking && !account && (groups.isLoading ? <p className="text-xs text-gray-500 dark:text-slate-400">Loading the groups. With many groups this takes up to a minute.</p>
        : groups.error ? <Failure error={groups.error} />
        : (
          <select className="input w-full" aria-label="WhatsApp group" value={groups.data?.some((g) => g.id === form.number) ? form.number : ''}
            onChange={(e) => { const g = groups.data?.find((x) => x.id === e.target.value); if (g) setForm({ ...form, number: g.id, name: form.name || g.name }); }}>
            <option value="">{groups.data?.length ? 'Choose a group' : 'This phone is in no groups'}</option>
            {groups.data?.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
        ))}
      <SiteChooser value={form.site_ids} reach={reach} onChange={(site_ids) => setForm({ ...form, site_ids })} />
      {save.error && <Failure error={save.error} />}
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
        <button type="button" className="btn-primary" disabled={!ready || save.isPending} onClick={store}>{save.isPending ? 'Saving…' : 'Save'}</button>
      </div>
    </div>
  );
}

function SitesLine({ r }: { r: WhatsAppRecipient }) {
  const sites = useSites();
  if (!sites) return null;
  const list = followed(r.site_ids, r.access_site_ids ?? null, sites);
  if (list?.length === 0) return <p className="text-xs text-amber-700 dark:text-amber-400">Sem nenhum site: não recebe alertas. Edite para escolher.</p>;
  return (
    <p className="text-xs text-gray-500 dark:text-slate-400 flex items-start gap-1.5">
      <MapPin className="w-3.5 h-3.5 flex-shrink-0 mt-px" /><span>{list ? list.map((s) => s.name).join(', ') : 'Todos os sites'}</span>
    </p>
  );
}

function RecipientsSection({ data, isAdmin }: { data: WhatsAppSettingsData; isAdmin: boolean }) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState<string | null>(null);
  const change = useSave();
  const test = useMutation({
    meta: { inlineError: true },
    mutationFn: (r: WhatsAppRecipient) => whatsappApi.test(r.number, r.name),
    onSettled: () => qc.invalidateQueries({ queryKey: ['whatsapp', 'messages'] }),
  });
  const list = data.recipients;
  // An active recipient gets what was chosen here, so only the other contacts are told apart.
  const contacts = data.organization_contacts.filter((c) => !list.some((r) => r.enabled && r.number === c.number));

  return (
    <Section icon={Users} title="Recipients" hint="people and groups that get the alerts" action={isAdmin && editing === null && (
      <button type="button" className="btn-primary text-xs flex items-center gap-1" onClick={() => setEditing('new')}><Plus className="w-3.5 h-3.5" />Add</button>
    )}>
      {list.length === 0 && editing === null && <p className="text-sm text-gray-500 dark:text-slate-400">Ninguém recebe alertas ainda. Adicione um usuário, um número ou um grupo.</p>}
      {list.map((r) => editing === recipientKey(r) ? <RecipientForm key={recipientKey(r)} initial={r} others={list} onClose={() => setEditing(null)} /> : (
        <div key={recipientKey(r)} className="rounded-lg border border-gray-200 dark:border-slate-700 p-3 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <input type="checkbox" className="rounded" aria-label={`Send to ${r.name}`} checked={r.enabled} disabled={!isAdmin || change.isPending}
              onChange={(e) => change.mutate({ recipients: list.map((x) => (x === r ? { ...r, enabled: e.target.checked } : x)) })} />
            <span className={clsx('text-sm font-medium', r.enabled ? 'text-gray-900 dark:text-white' : 'text-gray-400 dark:text-slate-500')}>{r.name}</span>
            <span className="text-xs text-gray-500 dark:text-slate-400">{r.number.endsWith('@g.us') ? 'group' : r.number && `+${r.number}`}</span>
            {r.user_id !== undefined && <span className="text-xs px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300">Usuário</span>}
            {isAdmin && (
              <div className="ml-auto flex items-center gap-1">
                <button type="button" className="btn-secondary text-xs flex items-center gap-1.5" disabled={test.isPending || !r.number} onClick={() => test.mutate(r)}>
                  <Send className="w-3.5 h-3.5" />{test.isPending && test.variables === r ? 'Sending…' : 'Send test'}
                </button>
                <button type="button" className="p-1.5 text-gray-400 hover:text-blue-600" title="Edit" onClick={() => setEditing(recipientKey(r))}><Pencil className="w-4 h-4" /></button>
                <button type="button" className="p-1.5 text-gray-400 hover:text-red-600" title="Remove" onClick={() => { if (confirm(`Stop sending alerts to ${r.name}?`)) change.mutate({ recipients: list.filter((x) => x !== r) }); }}><Trash2 className="w-4 h-4" /></button>
              </div>
            )}
          </div>
          <SitesLine r={r} />
          {!r.number && <p className="text-xs text-amber-700 dark:text-amber-400">Este usuário está sem WhatsApp no cadastro: não recebe alertas.</p>}
          {test.variables?.number === r.number && test.isSuccess && <p className="text-xs text-green-700 dark:text-green-400 flex items-center gap-1.5"><Check className="w-3.5 h-3.5" />Test sent. Check WhatsApp.</p>}
          {test.variables?.number === r.number && test.error && <Failure error={test.error} />}
        </div>
      ))}
      {contacts.length > 0 && (
        <p className="text-xs text-gray-500 dark:text-slate-400">
          Quando um equipamento de qualquer site fica offline ou volta, também avisa {contacts.map((c) => c.name).join(EN ? ' and ' : ' e ')}.{' '}
          <Link className="text-blue-600 dark:text-blue-400 underline" to="/settings?tab=organization">Mudar em Organização</Link>
        </p>
      )}
      {editing === 'new' && <RecipientForm others={list} onClose={() => setEditing(null)} />}
      {change.error && <Failure error={change.error} />}
    </Section>
  );
}

// ─── Message texts ───────────────────────────────────────────────────────────

function TemplatesSection({ data, isAdmin }: { data: WhatsAppSettingsData; isAdmin: boolean }) {
  const [type, setType] = useState('default');
  const saved = new Map(Object.entries(data.templates));
  const inherited = (type !== 'default' && saved.get('default')) || data.default_template;
  const current = saved.get(type) ?? inherited;
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? current;
  const save = useSave(() => setDraft(null));
  const preview = useQuery({
    queryKey: ['whatsapp', 'preview', type, text],
    queryFn: () => whatsappApi.preview(type, text).then((r) => r.data.text),
    enabled: !!text.trim(), placeholderData: (old) => old, retry: false,
  });
  const store = (value: string | null) => {
    const next = new Map(saved);
    if (value === null) next.delete(type); else next.set(type, value);
    save.mutate({ templates: Object.fromEntries(next) });
  };

  return (
    <Section icon={FileText} title="Messages" hint="the text each alert is sent with">
      <div>
        <label className="label" htmlFor="wa-type">Alert</label>
        <select id="wa-type" className="input w-full sm:w-80" value={type}
          onChange={(e) => { if (draft === null || draft === current || confirm('Discard the text you changed?')) { setType(e.target.value); setDraft(null); save.reset(); } }}>
          <option value="default">Standard text, for every alert</option>
          {data.events.map((e) => <option key={e.type} value={e.type}>{e.label}{saved.has(e.type) ? ' ✎' : ''}</option>)}
        </select>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div>
          <label className="label" htmlFor="wa-text">Text</label>
          <textarea id="wa-text" className="input w-full font-mono text-sm" rows={9} maxLength={2000} disabled={!isAdmin} value={text} onChange={(e) => setDraft(e.target.value)} />
          {isAdmin && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {data.variables.map((v) => (
                <button key={v} type="button" className="text-xs font-mono px-1.5 py-0.5 rounded bg-gray-100 dark:bg-slate-700 text-gray-600 dark:text-slate-300 hover:bg-gray-200 dark:hover:bg-slate-600" onClick={() => setDraft(`${text}{${v}}`)}>{`{${v}}`}</button>
              ))}
            </div>
          )}
        </div>
        <div>
          <div className="label">Example</div>
          <div className="rounded-lg bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 p-3 text-sm whitespace-pre-wrap break-words text-gray-800 dark:text-slate-200">{preview.data ?? ''}</div>
          <p className="mt-1 text-xs text-gray-500 dark:text-slate-400">WhatsApp shows *text* in bold and _text_ in italics. A line whose fields are all empty is left out.</p>
        </div>
      </div>
      {save.error && <Failure error={save.error} />}
      {isAdmin && (
        <div className="flex justify-end gap-2">
          {saved.has(type) && <button type="button" className="btn-secondary flex items-center gap-1.5" disabled={save.isPending} onClick={() => store(null)}><RotateCcw className="w-3.5 h-3.5" />Back to standard</button>}
          <button type="button" className="btn-primary" disabled={text === current || !text.trim() || save.isPending} onClick={() => store(text)}>{save.isPending ? 'Saving…' : 'Save text'}</button>
        </div>
      )}
    </Section>
  );
}

// ─── History ─────────────────────────────────────────────────────────────────

const BADGE = {
  sent: 'bg-green-100 dark:bg-green-900/30 text-green-800 dark:text-green-300',
  queued: 'bg-amber-100 dark:bg-amber-900/30 text-amber-800 dark:text-amber-300',
  failed: 'bg-red-100 dark:bg-red-900/30 text-red-800 dark:text-red-300',
};

function HistorySection({ data, isAdmin }: { data: WhatsAppSettingsData; isAdmin: boolean }) {
  const qc = useQueryClient();
  const { formatDateTime } = useDateTimeFormat();
  const [status, setStatus] = useState('');
  const [pages, setPages] = useState<string[]>([]);
  const before = pages[pages.length - 1];
  const { data: rows, isError } = useQuery({
    queryKey: ['whatsapp', 'messages', status, before],
    queryFn: () => whatsappApi.messages({ status: status || undefined, before }).then((r) => r.data),
    refetchInterval: 15_000, placeholderData: (old) => old,
  });
  const retry = useMutation({ mutationFn: (id: string) => whatsappApi.retry(id), onSettled: () => qc.invalidateQueries({ queryKey: ['whatsapp', 'messages'] }) });
  const label = (type: string) => data.events.find((e) => e.type === type)?.label ?? type;

  return (
    <Section icon={History} title="History" hint="the last 90 days" action={(
      <select className="input text-xs py-1" aria-label="Filter by status" value={status} onChange={(e) => { setStatus(e.target.value); setPages([]); }}>
        <option value="">All</option><option value="sent">Sent</option><option value="queued">Waiting</option><option value="failed">Failed</option>
      </select>
    )}>
      {isError && <Failure>Could not load the history.</Failure>}
      {rows?.length === 0 && <p className="text-sm text-gray-500 dark:text-slate-400">No messages here.</p>}
      {!!rows?.length && (
        <div className="divide-y divide-gray-100 dark:divide-slate-700/50 -my-2">
          {rows.map((m) => (
            <div key={m.id} className="py-2.5 flex flex-wrap items-start gap-x-3 gap-y-1">
              <span className={clsx('text-xs px-1.5 py-0.5 rounded font-medium', BADGE[m.status])}>{m.status === 'sent' ? 'Sent' : m.status === 'queued' ? 'Waiting' : 'Failed'}</span>
              <div className="min-w-0 flex-1">
                <details>
                  <summary className="text-sm text-gray-900 dark:text-white cursor-pointer">{m.event_type === 'test' ? 'Test message' : label(m.event_type)}{m.device_name ? ` · ${m.device_name}` : ''}</summary>
                  <pre className="mt-1 text-xs whitespace-pre-wrap break-words text-gray-600 dark:text-slate-300 font-sans">{m.text}</pre>
                </details>
                {m.last_error && <p className={clsx('text-xs mt-0.5', m.status === 'failed' ? 'text-red-600 dark:text-red-400' : 'text-amber-700 dark:text-amber-400')}>{m.last_error}</p>}
              </div>
              <div className="text-xs text-gray-500 dark:text-slate-400 text-right">
                <div>{m.recipient_name}</div>
                <div>{formatDateTime(m.sent_at ?? m.created_at)}</div>
              </div>
              {isAdmin && m.status === 'failed' && m.event_type !== 'test' && (
                <button type="button" className="p-1 text-gray-400 hover:text-blue-600" title="Send again" disabled={retry.isPending} onClick={() => retry.mutate(m.id)}><RotateCcw className="w-4 h-4" /></button>
              )}
            </div>
          ))}
        </div>
      )}
      {(pages.length > 0 || rows?.length === 25) && (
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary text-xs" disabled={pages.length === 0} onClick={() => setPages(pages.slice(0, -1))}>Newer</button>
          <button type="button" className="btn-secondary text-xs" disabled={rows?.length !== 25} onClick={() => { const last = rows?.[rows.length - 1]; if (last) setPages([...pages, last.id]); }}>Older</button>
        </div>
      )}
    </Section>
  );
}

/** WhatsApp alerts through the operator's own Evolution API server. */
export default function WhatsAppSettings({ isAdmin, onOpenAlerting }: { isAdmin: boolean; onOpenAlerting: () => void }) {
  const { data, error } = useQuery({
    queryKey: ['whatsapp', 'settings'], queryFn: () => whatsappApi.get().then((r) => r.data),
    // Numbers and sites also change on the users page.
    refetchOnMount: 'always',
  });
  if (error) return <div className="card p-5"><Failure error={error} /></div>;
  if (!data) return <div className="card p-5 text-sm text-gray-500 dark:text-slate-400">Loading…</div>;
  return (
    <div className="space-y-4">
      {/* Keyed by what is saved, so the form starts over from it after a save. */}
      <ConnectionSection key={`${data.server_url}|${data.instance}|${data.configured}`} data={data} isAdmin={isAdmin} />
      {data.configured && (
        <>
          <p className="text-sm text-gray-600 dark:text-slate-300">
            To choose which alerts go to WhatsApp, open <button type="button" className="text-blue-600 dark:text-blue-400 underline" onClick={onOpenAlerting}>Alerting</button>.
          </p>
          <RecipientsSection data={data} isAdmin={isAdmin} />
          <TemplatesSection data={data} isAdmin={isAdmin} />
          <HistorySection data={data} isAdmin={isAdmin} />
        </>
      )}
    </div>
  );
}
