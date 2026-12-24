import { useId, useMemo, useRef, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, BellRing, Building2, Check, Code2, ExternalLink, Globe, Loader2, Mail, MapPin, MessageCircle, Phone, type LucideIcon } from 'lucide-react';
import clsx from 'clsx';
import { AUTHOR_URL, BRAND, DEVELOPER } from '../../brand';
import { organizationApi, type Organization, type OrganizationData } from '../../services/api';
import {
  BRAZIL_STATES, completeCep, countries, countryLabels, organizationForm, withCepAddress,
} from '../../utils/organization';
import { formatPhone } from '../../utils/siteDetails';

const errorText = (e: unknown, fallback: string) =>
  (e as { response?: { data?: { error?: string } } })?.response?.data?.error ?? fallback;

function Failure({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="text-xs text-red-600 dark:text-red-400 flex items-start gap-1.5">
      <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0 mt-px" /><span>{children}</span>
    </p>
  );
}

function Group({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children: ReactNode }) {
  return (
    <section className="p-5 space-y-3">
      <h4 className="text-sm font-semibold text-gray-700 dark:text-slate-200 flex items-center gap-2">
        <Icon className="w-4 h-4 text-gray-400 dark:text-slate-500" />{title}
      </h4>
      <div className="grid grid-cols-1 sm:grid-cols-6 gap-3">{children}</div>
    </section>
  );
}

// ─── The organization ────────────────────────────────────────────────────────

function OrganizationForm({ saved, cepLookup, alertsState, isAdmin, saving, onSave, onEdit }: {
  saved: Organization | null; cepLookup: boolean; alertsState: OrganizationData['offline_alerts_state']; isAdmin: boolean; saving: boolean;
  onSave: (data: Organization) => void; onEdit: () => void;
}) {
  const id = useId();
  const initial = useMemo(() => organizationForm(saved), [saved]);
  const [form, setForm] = useState(initial);
  const list = useMemo(() => countries(), []);
  const labels = countryLabels(form.country);
  const brazil = form.country === 'BR';
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);

  const set = (patch: Partial<Organization>) => { setForm((f) => ({ ...f, ...patch })); onEdit(); };

  // The CEP being looked up, so a slow answer never fills in the address of an earlier one.
  const wanted = useRef<string | null>(null);
  const previous = useRef<Pick<Organization, 'street' | 'district' | 'city' | 'region'> | null>(saved);
  const lookup = useMutation({
    meta: { inlineError: true },
    mutationFn: (cep: string) => organizationApi.cep(cep).then((r) => r.data),
    onSuccess: (found, cep) => {
      if (wanted.current !== cep) return;
      const before = previous.current;
      previous.current = found;
      setForm((f) => withCepAddress(f, found, before));
      onEdit();
    },
  });
  const typePostalCode = (text: string) => {
    const cep = brazil && cepLookup ? completeCep(text) : null;
    const isNew = cep !== null && cep !== completeCep(form.postal_code);
    set({ postal_code: text });
    if (isNew) { wanted.current = cep; lookup.mutate(cep); }
    else if (cep === null) { wanted.current = null; lookup.reset(); }
  };
  const chooseCountry = (country: string) => {
    wanted.current = null;
    lookup.reset();
    // A state's letters mean nothing in another country, and Brazil takes only its own.
    set({ country, region: '' });
  };

  const field = (key: Exclude<keyof Organization, 'offline_alerts'>, label: string, width: string, props: InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div className={width}>
      <label className="label" htmlFor={`${id}-${key}`}>{label}</label>
      <input id={`${id}-${key}`} className="input w-full" value={form[key]} onChange={(e) => set({ [key]: e.target.value })} {...props} />
    </div>
  );
  const mobile = { type: 'tel', maxLength: 40, placeholder: brazil ? '65 99999-1234' : '+351 912 345 678' };
  const half = 'sm:col-span-3';
  const third = 'sm:col-span-2';

  return (
    <form onSubmit={(e) => { e.preventDefault(); onSave(form); }}>
      <fieldset disabled={!isAdmin} className="min-w-0 divide-y divide-gray-100 dark:divide-slate-700/50">
        <Group icon={Building2} title="Identificação">
          <div className={half}>
            <label className="label" htmlFor={`${id}-country`}>País *</label>
            <select id={`${id}-country`} className="input w-full" value={form.country} onChange={(e) => chooseCountry(e.target.value)}>
              {list.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
            </select>
          </div>
          {field('tax_id', labels.taxId, half, { maxLength: 40 })}
          {field('legal_name', brazil ? 'Razão social ou nome completo *' : 'Nome legal da empresa *', half, { maxLength: 200, required: true })}
          {field('trade_name', brazil ? 'Nome fantasia' : 'Nome comercial', half, { maxLength: 200 })}
          {brazil && field('state_registration', 'Inscrição estadual', half, { maxLength: 40, placeholder: 'Número ou ISENTO' })}
        </Group>

        <Group icon={MapPin} title="Endereço">
          <div className={third}>
            <label className="label" htmlFor={`${id}-postal_code`}>{labels.postalCode}</label>
            <input id={`${id}-postal_code`} className="input w-full" maxLength={20} inputMode={brazil ? 'numeric' : 'text'} placeholder={brazil ? '00000-000' : ''}
              value={form.postal_code} onChange={(e) => typePostalCode(e.target.value)} />
            {brazil && (
              <div className="mt-1" aria-live="polite">
                {lookup.isPending ? <p className="text-xs text-gray-500 dark:text-slate-400 flex items-center gap-1.5"><Loader2 className="w-3.5 h-3.5 animate-spin" />Buscando o endereço…</p>
                  : lookup.error ? <Failure>{errorText(lookup.error, 'Não foi possível consultar o CEP. Preencha o endereço.')}</Failure>
                  : lookup.isSuccess ? <p className="text-xs text-green-700 dark:text-green-400 flex items-center gap-1.5"><Check className="w-3.5 h-3.5" />Endereço encontrado. Confira e informe o número.</p>
                  : <p className="text-xs text-gray-500 dark:text-slate-400">{cepLookup ? 'O endereço é preenchido pelo CEP.' : 'A consulta de CEP está desligada no Modo sem internet.'}</p>}
              </div>
            )}
          </div>
          {field('street', brazil ? 'Rua ou avenida' : 'Endereço', 'sm:col-span-4', { maxLength: 200 })}
          {field('number', 'Número', third, { maxLength: 20 })}
          {field('complement', 'Complemento', third, { maxLength: 120 })}
          {field('district', brazil ? 'Bairro' : 'Bairro ou distrito', third, { maxLength: 120 })}
          {field('city', 'Cidade', half, { maxLength: 120 })}
          {brazil ? (
            <div className={half}>
              <label className="label" htmlFor={`${id}-region`}>{labels.region}</label>
              <select id={`${id}-region`} className="input w-full" value={form.region} onChange={(e) => set({ region: e.target.value })}>
                <option value="">Escolha</option>
                {BRAZIL_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
          ) : field('region', labels.region, half, { maxLength: 120 })}
        </Group>

        <Group icon={Phone} title="Contato da empresa">
          {field('phone', 'Telefone', third, { type: 'tel', maxLength: 40, placeholder: brazil ? '65 3333-1234' : '+351 212 345 678' })}
          {field('email', 'E-mail', third, { type: 'text', inputMode: 'email', maxLength: 254, placeholder: 'contato@empresa.com' })}
          {field('website', 'Página na internet', third, { type: 'text', inputMode: 'url', maxLength: 300, placeholder: 'www.empresa.com' })}
        </Group>

        <Group icon={BellRing} title="Quem cuida do sistema">
          {field('coordinator_name', 'Coordenador do sistema *', half, { maxLength: 80, required: true })}
          {field('coordinator_whatsapp', 'WhatsApp do coordenador *', half, { ...mobile, required: true })}
          {field('support_name', 'Técnico de suporte', half, { maxLength: 80 })}
          {field('support_whatsapp', 'WhatsApp do técnico', half, mobile)}
          <div className="sm:col-span-6 space-y-2">
            <label className="flex items-start gap-2 text-sm text-gray-700 dark:text-slate-300">
              <input type="checkbox" className="rounded mt-0.5" checked={form.offline_alerts} onChange={(e) => set({ offline_alerts: e.target.checked })} />
              <span>Avisar os dois no WhatsApp quando um equipamento ficar offline e quando ele voltar</span>
            </label>
            {form.offline_alerts && alertsState !== 'ready' && (
              <p className="text-xs text-amber-700 dark:text-amber-400 flex items-start gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0 mt-px" />
                {alertsState === 'no_whatsapp'
                  ? <span>Os avisos ainda não saem: <Link className="underline" to="/settings?tab=whatsapp">conecte o WhatsApp</Link>.</span>
                  : <span>Os avisos ainda não saem: <Link className="underline" to="/settings?tab=alerting">ligue o alerta de equipamento offline para o WhatsApp</Link>.</span>}
              </p>
            )}
          </div>
        </Group>
      </fieldset>
      {isAdmin && (
        <div className="px-5 pb-5 flex justify-end">
          <button type="submit" className="btn-primary" disabled={!dirty || saving || lookup.isPending}>
            {saving ? 'Salvando…' : 'Salvar organização'}
          </button>
        </div>
      )}
    </form>
  );
}

function OrganizationCard({ isAdmin }: { isAdmin: boolean }) {
  const qc = useQueryClient();
  const { data, error } = useQuery({ queryKey: ['organization'], queryFn: () => organizationApi.get().then((r) => r.data) });
  const save = useMutation({
    meta: { inlineError: true },
    mutationFn: (form: Organization) => organizationApi.save(form).then((r) => r.data.organization),
    onSuccess: (organization) => qc.setQueryData(['organization'], (old: typeof data) => (old ? { ...old, organization } : old)),
  });

  return (
    <div className="card overflow-hidden">
      <div className="px-5 py-4 border-b border-gray-200 dark:border-slate-700">
        <h3 className="font-semibold text-gray-900 dark:text-white flex items-center gap-2"><Building2 className="w-4 h-4 text-blue-500" />Sua organização</h3>
        <p className="mt-1 text-xs text-gray-500 dark:text-slate-400">
          Os dados da empresa que usa este sistema. Ficam só neste servidor e nos backups dele. Os campos com * são obrigatórios.
        </p>
      </div>
      {error ? <div className="p-5"><Failure>{errorText(error, 'Não foi possível carregar os dados.')}</Failure></div>
        : !data ? <div className="p-5"><Loader2 className="w-5 h-5 animate-spin text-gray-400" /></div>
        : (
          // Starts over only when the saved record changes, so a background refresh keeps what is being typed.
          <OrganizationForm key={JSON.stringify(data.organization)} saved={data.organization} cepLookup={data.cep_lookup} alertsState={data.offline_alerts_state}
            isAdmin={isAdmin} saving={save.isPending} onSave={(f) => save.mutate(f)} onEdit={() => { if (!save.isIdle) save.reset(); }} />
        )}
      {save.error && <div className="px-5 pb-5"><Failure>{errorText(save.error, 'Não foi possível salvar. Tente de novo.')}</Failure></div>}
      {save.isSuccess && <p role="status" className="px-5 pb-5 text-xs text-green-700 dark:text-green-400 flex items-center gap-1.5"><Check className="w-3.5 h-3.5" />Organização salva.</p>}
    </div>
  );
}

// ─── The developer of this version ───────────────────────────────────────────

const SUBJECT = `Suporte ou customização do ${BRAND}`;
const WHATSAPP_URL = `https://wa.me/${DEVELOPER.whatsapp}?text=${encodeURIComponent(`Olá! Quero falar sobre suporte ou customização do ${BRAND}.`)}`;
const EMAIL_URL = `mailto:${DEVELOPER.email}?subject=${encodeURIComponent(SUBJECT)}`;

function Out({ href, className, children }: { href: string; className?: string; children: ReactNode }) {
  return <a href={href} target="_blank" rel="noopener noreferrer" className={clsx('inline-flex items-center gap-1.5', className)}>{children}</a>;
}

function DeveloperCard() {
  const link = 'text-sm text-blue-600 dark:text-blue-400 hover:underline';
  return (
    <section className="card p-5 space-y-4">
      <div>
        <h3 className="font-semibold text-gray-900 dark:text-white flex items-center gap-2"><Code2 className="w-4 h-4 text-blue-500" />Desenvolvedor desta versão</h3>
        <p className="mt-1 text-xs text-gray-500 dark:text-slate-400">
          Fale com ele para contratar suporte ou customização, ou para tirar dúvidas sobre o sistema.
        </p>
      </div>
      <div>
        <div className="font-medium text-gray-900 dark:text-white">{DEVELOPER.name}</div>
        <div className="text-sm text-gray-600 dark:text-slate-300">{DEVELOPER.role}</div>
        <div className="text-sm text-gray-600 dark:text-slate-300">{DEVELOPER.company} · {DEVELOPER.place}</div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Out href={WHATSAPP_URL} className="btn-primary text-sm"><MessageCircle className="w-4 h-4" />WhatsApp {formatPhone(DEVELOPER.whatsapp)}</Out>
        <Out href={EMAIL_URL} className="btn-secondary text-sm"><Mail className="w-4 h-4" />{DEVELOPER.email}</Out>
        <Out href={AUTHOR_URL} className="btn-secondary text-sm"><Code2 className="w-4 h-4" />Perfil no GitHub</Out>
      </div>
      <div className="flex flex-wrap gap-x-5 gap-y-2 pt-1">
        {DEVELOPER.websites.map((url) => (
          <Out key={url} href={url} className={link}><Globe className="w-3.5 h-3.5" />{new URL(url).hostname}<ExternalLink className="w-3 h-3 opacity-60" /></Out>
        ))}
      </div>
    </section>
  );
}

export default function OrganizationSettings({ isAdmin }: { isAdmin: boolean }) {
  return (
    <div className="max-w-4xl space-y-4">
      <OrganizationCard isAdmin={isAdmin} />
      <DeveloperCard />
    </div>
  );
}
