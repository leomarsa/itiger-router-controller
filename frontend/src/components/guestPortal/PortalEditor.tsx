import { useEffect, useId, useRef, useState, type InputHTMLAttributes } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { ExternalLink, Scale } from 'lucide-react';
import { guestPortalApi, type PortalConfig, type PortalState } from '../../services/api';
import { readLogo, TEMPLATES } from '../../utils/guestPortal';
import PortalDomain from './PortalDomain';
import { errorText, Failure, Section } from './parts';

/** The guests' page of one router: look, access, privacy and where it is in use. */
export default function PortalEditor({ deviceId, servers, canEdit }: { deviceId: number; servers: string[]; canEdit: boolean }) {
  const { data, error } = useQuery({ queryKey: ['guest-portal', deviceId], queryFn: () => guestPortalApi.get(deviceId).then((r) => r.data), refetchOnWindowFocus: false });
  if (error) return <div className="card p-5"><Failure>{errorText(error, 'Não foi possível abrir a página do visitante.')}</Failure></div>;
  if (!data) return <div className="card p-10 text-center text-sm text-gray-500 dark:text-slate-400">Carregando…</div>;
  return <Editor deviceId={deviceId} state={data} servers={servers} canEdit={canEdit} />;
}

type TextKey = 'brand' | 'title' | 'subtitle' | 'highlight' | 'footer' | 'address_purpose' | 'controller' | 'document' | 'contact' | 'seller_address' | 'support_whatsapp';
type NumberKey = 'free_minutes' | 'free_every_hours' | 'retention_months' | 'pix_minutes' | 'pix_times';

function Editor({ deviceId, state, servers, canEdit }: { deviceId: number; state: PortalState; servers: string[]; canEdit: boolean }) {
  const id = useId();
  const qc = useQueryClient();
  const [form, setForm] = useState<PortalConfig>(state.config);
  const [logo, setLogo] = useState(state.logo);
  const [enabled, setEnabled] = useState(state.enabled);
  const [reviewed, setReviewed] = useState(false);
  const [logoError, setLogoError] = useState('');
  const [step, setStep] = useState<1 | 2>(1);
  const file = useRef<HTMLInputElement>(null);
  const set = (patch: Partial<PortalConfig>) => setForm((f) => ({ ...f, ...patch }));

  // The preview follows the typing, half a second behind.
  const [shown, setShown] = useState({ config: form, logo });
  useEffect(() => {
    const t = window.setTimeout(() => setShown({ config: form, logo }), 500);
    return () => window.clearTimeout(t);
  }, [form, logo]);
  const preview = useQuery({
    queryKey: ['guest-portal-preview', deviceId, shown, step], enabled: canEdit, retry: false, gcTime: 0, placeholderData: keepPreviousData,
    queryFn: () => guestPortalApi.preview(deviceId, { ...shown, step }).then((r) => r.data),
  });

  const save = useMutation({
    meta: { inlineError: true },
    mutationFn: () => guestPortalApi.save(deviceId, { config: form, logo, enabled, reviewed }),
    onSuccess: () => { setReviewed(false); return qc.invalidateQueries({ queryKey: ['guest-portal', deviceId] }); },
  });
  const dirty = enabled !== state.enabled || logo !== state.logo || JSON.stringify(form) !== JSON.stringify(state.config);

  const text = (key: TextKey, label: string, props: InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div>
      <label className="label" htmlFor={`${id}-${key}`}>{label}</label>
      <input id={`${id}-${key}`} className="input w-full" value={form[key]} onChange={(e) => set({ [key]: e.target.value })} {...props} />
    </div>
  );
  const number = (key: NumberKey, label: string, min: number, max: number) => (
    <div>
      <label className="label" htmlFor={`${id}-${key}`}>{label}</label>
      <input id={`${id}-${key}`} type="number" min={min} max={max} className="input w-full" value={form[key] || (min === 0 ? 0 : '')} onChange={(e) => set({ [key]: Number(e.target.value) })} />
    </div>
  );
  const tick = (key: 'voucher' | 'free' | 'ask_address' | 'pix' | 'pix_charge_whatsapp' | 'pix_whatsapp' | 'pix_warn' | 'keep_usage', label: string, disabled = false) => (
    <label className="flex items-start gap-2 text-sm text-gray-700 dark:text-slate-300">
      <input type="checkbox" className="rounded mt-0.5" disabled={disabled} checked={form[key]} onChange={(e) => set({ [key]: e.target.checked })} /><span>{label}</span>
    </label>
  );
  const chooseLogo = async (picked: File | undefined) => {
    if (!picked) return;
    setLogoError('');
    try { setLogo(await readLogo(picked)); } catch { setLogoError('Não foi possível ler essa imagem. Use PNG, JPG ou WebP.'); }
  };

  return (
    <div className={clsx('grid gap-5 items-start', canEdit && 'xl:grid-cols-[minmax(0,1fr)_400px]')}>
      <div className="space-y-5 min-w-0">
      <PortalDomain />
      <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <fieldset disabled={!canEdit} className="space-y-5 min-w-0">
          <Section title="Aparência" note="Escolha um modelo e troque o logo, a cor e as frases.">
            <div role="radiogroup" aria-label="Modelo" className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {TEMPLATES.map((t) => (
                <label key={t.id} className={clsx('rounded-xl border-2 p-2 cursor-pointer has-[:focus-visible]:ring-2 ring-blue-400',
                  form.template === t.id ? 'border-blue-500' : 'border-gray-200 dark:border-slate-700')}>
                  <input type="radio" name={`${id}-template`} className="sr-only" checked={form.template === t.id} onChange={() => set({ template: t.id })} />
                  <span aria-hidden className="block h-16 rounded-lg overflow-hidden border border-black/10" style={{ background: t.colors[1] }}>
                    <span className="block h-7" style={{ background: t.colors[0] }} />
                    <span className="block h-3 mx-3 mt-3 rounded" style={{ background: t.colors[2] }} />
                  </span>
                  <span className="block mt-2 text-sm font-medium text-gray-900 dark:text-white">{t.name}</span>
                  <span className="block text-xs text-gray-500 dark:text-slate-400">{t.hint}</span>
                </label>
              ))}
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <span className="label">Logo</span>
                <div className="flex flex-wrap items-center gap-2">
                  {logo ? <img src={logo} alt="Logo escolhido" className="h-10 max-w-[8rem] object-contain rounded bg-gray-100 dark:bg-slate-700" />
                    : <span className="text-sm text-gray-500 dark:text-slate-400">Logo do iTiger</span>}
                  <button type="button" className="btn-secondary" onClick={() => file.current?.click()}>Trocar logo</button>
                  {logo && <button type="button" className="btn-secondary" onClick={() => setLogo(null)}>Usar o do iTiger</button>}
                  <input ref={file} type="file" aria-label="Arquivo do logo" accept="image/png,image/jpeg,image/webp" className="hidden"
                    onChange={(e) => { void chooseLogo(e.target.files?.[0]); e.target.value = ''; }} />
                </div>
                {logoError && <Failure>{logoError}</Failure>}
              </div>
              <div>
                <label className="label" htmlFor={`${id}-color`}>Cor do botão</label>
                <div className="flex items-center gap-2">
                  <input id={`${id}-color`} type="color" className="h-10 w-14 rounded border border-gray-300 dark:border-slate-600 bg-transparent"
                    value={form.color || TEMPLATES.find((t) => t.id === form.template)!.colors[2]} onChange={(e) => set({ color: e.target.value })} />
                  {form.color && <button type="button" className="btn-secondary" onClick={() => set({ color: '' })}>Voltar à cor do modelo</button>}
                </div>
              </div>
              {text('brand', 'Nome ao lado do logo', { maxLength: 40 })}
              {(form.template === 'evento' || form.template === 'comercio')
                && text('highlight', form.template === 'evento' ? 'Nome do evento, em destaque' : 'Oferta em destaque', { maxLength: 60 })}
              {text('title', 'Título', { maxLength: 80 })}
              {text('subtitle', 'Frase abaixo do título', { maxLength: 160 })}
              {text('footer', 'Rodapé', { maxLength: 160 })}
            </div>
          </Section>

          <Section title="Acesso e cadastro" note="Todos informam nome, sobrenome, CPF e WhatsApp/celular. O CPF é só conferido pelos números, sem consulta à Receita.">
            {tick('voucher', 'Entrar com o código de um voucher')}
            {tick('free', 'Oferecer um tempo grátis')}
            {form.free && (
              <div className="grid sm:grid-cols-2 gap-3 pl-6">
                {number('free_minutes', 'Minutos grátis', 5, 10_080)}
                {number('free_every_hours', 'Uma vez por CPF a cada (horas)', 1, 8_760)}
              </div>
            )}
            {tick('pix', 'Vender os planos por Pix', state.gateways === null && !state.config.pix)}
            {form.pix && (
              <div className="space-y-3 pl-6">
                {state.gateways === null ? <p className="text-sm text-gray-500 dark:text-slate-400">A conta que recebe é escolhida pelo administrador geral.</p>
                  : state.gateways.length === 0 ? <p className="text-sm text-gray-700 dark:text-slate-300">Cadastre primeiro a conta do Mercado Pago em <Link className="text-blue-600 dark:text-blue-400 hover:underline" to="/settings?tab=payment">Gateway de Pagamento</Link>.</p>
                  : (
                    <div>
                      <label className="label" htmlFor={`${id}-gateway`}>Conta que recebe</label>
                      <select id={`${id}-gateway`} className="input w-full" value={form.gateway_id ?? ''} onChange={(e) => set({ gateway_id: Number(e.target.value) || null })}>
                        <option value="">Escolha a conta</option>
                        {state.gateways.map((g) => <option key={g.id} value={g.id}>{g.test ? `${g.name} (teste)` : g.name}</option>)}
                      </select>
                      {state.gateways.find((g) => g.id === form.gateway_id)?.test && <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">Conta de teste: o acesso é liberado sem dinheiro de verdade. Troque antes de abrir ao público.</p>}
                    </div>
                  )}
                <div className="grid sm:grid-cols-2 gap-3">
                  {number('pix_minutes', 'Minutos para pagar', 3, 30)}
                  {number('pix_times', 'Vezes por dia (0 é sem limite)', 0, 50)}
                </div>
                <div>
                  {text('seller_address', 'Endereço de quem vende (aparece para o comprador)', { maxLength: 250 })}
                </div>
                {tick('pix_charge_whatsapp', 'Enviar os dados do Pix por WhatsApp quando o visitante liberar a internet para pagar')}
                {tick('pix_whatsapp', 'Enviar o código por WhatsApp quando o pagamento for confirmado')}
                {tick('pix_warn', 'Avisar por WhatsApp cerca de 15 minutos antes de o acesso terminar')}
                {(form.pix_charge_whatsapp || form.pix_whatsapp || form.pix_warn) && !state.whatsapp && <p className="pl-6 text-xs text-amber-700 dark:text-amber-400">O WhatsApp do painel não está ligado. Sem ele, nada é enviado: o Pix e o código aparecem só na página da compra.</p>}
                <p className="text-xs text-gray-500 dark:text-slate-400">A cada toque no botão, o visitante recebe esses minutos de internet para abrir o app do banco. Sem limite de vezes, alguém pode navegar sem pagar tocando de novo; o limite conta por CPF e por aparelho. Os planos e preços ficam em Financeiro WiFi, na aba Planos. O texto sobre a compra entra sozinho no aviso de privacidade e nos termos.</p>
              </div>
            )}
            {text('support_whatsapp', 'WhatsApp de atendimento (aparece para o visitante)', { type: 'tel', maxLength: 20, placeholder: '65 99999-1234' })}
            {tick('ask_address', 'Pedir também o endereço, sem obrigar. O CEP preenche a rua.')}
            {form.ask_address && <div className="pl-6">{text('address_purpose', 'Para que serve o endereço (aparece para o visitante)', { maxLength: 120 })}</div>}
          </Section>

          <Section title="Privacidade (LGPD)" note="A lei exige dizer quem guarda os dados, para quê e por quanto tempo.">
            <div className="grid sm:grid-cols-2 gap-3">
              {text('controller', 'Responsável pelos dados (empresa ou pessoa)', { maxLength: 200 })}
              {text('document', 'CNPJ ou CPF do responsável', { maxLength: 20 })}
              {text('contact', 'Contato para privacidade', { maxLength: 200, placeholder: 'privacidade@empresa.com.br' })}
              {number('retention_months', 'Apagar depois de (meses sem acesso)', 1, 60)}
            </div>
            {tick('keep_usage', 'Guardar o consumo de cada acesso: quanto foi baixado e enviado, sem os sites. O aviso de privacidade passa a dizer isso.')}
            <div className="flex items-start gap-2 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20 p-3 text-sm text-amber-900 dark:text-amber-200">
              <Scale className="w-4 h-4 flex-shrink-0 mt-0.5" />
              <p>Os dois textos abaixo são minutas. Peça a um advogado para revisar antes de abrir a página. Eles ajudam a cumprir a lei, mas não garantem que ninguém vá processar.</p>
            </div>
            {([['privacy', 'Aviso de privacidade'], ['terms', 'Termos de uso']] as const).map(([key, label]) => (
              <details key={key} className="rounded-lg border border-gray-200 dark:border-slate-700">
                <summary className="px-3 py-2.5 text-sm font-medium cursor-pointer text-gray-900 dark:text-white">{label}</summary>
                <div className="p-3 pt-0 space-y-3">
                  <textarea aria-label={label} className="input w-full font-mono text-xs" rows={14} maxLength={30_000} value={form[key]} onChange={(e) => set({ [key]: e.target.value })} />
                  <p className="text-xs text-gray-500 dark:text-slate-400">Os campos entre chaves duplas são preenchidos com os dados acima.</p>
                  {preview.data && (
                    <details>
                      <summary className="text-sm cursor-pointer text-blue-600 dark:text-blue-400">Ler como o visitante lê</summary>
                      <p className="mt-2 whitespace-pre-line break-words text-sm text-gray-700 dark:text-slate-300">{preview.data.texts[key]}</p>
                    </details>
                  )}
                </div>
              </details>
            ))}
          </Section>

          <Section title="Abrir para visitantes">
            {state.old_texts && <p className="rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20 p-3 text-sm text-amber-900 dark:text-amber-200">O sistema tem textos novos, que os visitantes ainda não veem. Abra os dois textos acima, em Ler como o visitante lê, confira, marque que foram revisados e salve.</p>}
            <label className="flex items-start gap-2 text-sm text-gray-700 dark:text-slate-300">
              <input type="checkbox" className="rounded mt-0.5" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
              <span>Página aberta: começa a receber cadastros de verdade</span>
            </label>
            {enabled && (
              <label className="flex items-start gap-2 text-sm text-gray-700 dark:text-slate-300">
                <input type="checkbox" className="rounded mt-0.5" checked={reviewed} onChange={(e) => setReviewed(e.target.checked)} />
                <span>Os textos de privacidade e os termos foram revisados. Preciso confirmar de novo só quando eles mudam.</span>
              </label>
            )}
            {save.error && <Failure>{errorText(save.error, 'Não foi possível salvar.')}</Failure>}
            <div className="flex flex-wrap items-center gap-3">
              <button className="btn-primary" disabled={save.isPending || (!dirty && !state.old_texts)}>{save.isPending ? 'Salvando…' : 'Salvar página'}</button>
              {save.isSuccess && !dirty && <span role="status" className="text-sm text-green-700 dark:text-green-400">Página salva.</span>}
            </div>
          </Section>
        </fieldset>
      </form>
      <OnRouter deviceId={deviceId} state={state} servers={servers} canEdit={canEdit} />
      </div>
      {canEdit && <Preview html={preview.data?.html} error={preview.error} step={step} onStep={setStep} />}
    </div>
  );
}

/** Drawn as an isolated frame: it runs no script and reaches nothing. */
function Preview({ html, error, step, onStep }: { html: string | undefined; error: unknown; step: 1 | 2; onStep: (s: 1 | 2) => void }) {
  return (
    <aside className="card p-4 space-y-3 xl:sticky xl:top-4 min-w-0">
      <div className="flex items-center gap-1">
        <h3 className="text-sm font-semibold text-gray-900 dark:text-white mr-auto">Como fica no celular</h3>
        {([[1, 'Entrada'], [2, 'Cadastro']] as const).map(([n, name]) => (
          <button key={n} type="button" aria-pressed={step === n} onClick={() => onStep(n)}
            className={clsx('px-2.5 py-1 rounded-lg text-xs font-medium', step === n ? 'bg-blue-600 text-white' : 'text-gray-600 dark:text-slate-300 hover:bg-gray-100 dark:hover:bg-slate-700')}>{name}</button>
        ))}
      </div>
      {Boolean(error) && <Failure>{errorText(error, 'Não foi possível desenhar a página.')}</Failure>}
      <iframe title="Página do visitante" sandbox="" srcDoc={html ?? ''} className="block w-full max-w-[368px] mx-auto h-[640px] max-h-[70vh] rounded-xl border border-gray-200 dark:border-slate-700 bg-white" />
    </aside>
  );
}

function OnRouter({ deviceId, state, servers, canEdit }: { deviceId: number; state: PortalState; servers: string[]; canEdit: boolean }) {
  const id = useId();
  const qc = useQueryClient();
  const [server, setServer] = useState('');
  const chosen = server || servers[0] || '';
  const done = () => qc.invalidateQueries({ queryKey: ['guest-portal', deviceId] });
  const install = useMutation({ meta: { inlineError: true }, mutationFn: (name: string) => guestPortalApi.install(deviceId, name), onSettled: done });
  const remove = useMutation({ meta: { inlineError: true }, mutationFn: () => guestPortalApi.uninstall(deviceId), onSettled: done });
  const busy = install.isPending || remove.isPending;
  const failure = install.error ?? remove.error;
  const moved = state.router !== null && state.host !== '' && state.router.host !== state.host;

  return (
    <Section title="No roteador" note="O roteador só muda quando você usa os botões daqui. Ele passa a mandar o visitante para esta página, e a página antiga dele fica guardada.">
      {state.url && (
        <p className="text-sm text-gray-700 dark:text-slate-300 break-all">
          <a className="text-blue-600 dark:text-blue-400 hover:underline" href={state.url} target="_blank" rel="noreferrer">{state.url}<ExternalLink className="w-3.5 h-3.5 inline ml-1" /></a>
        </p>
      )}
      {state.router ? (
        <>
          <p className="text-sm text-gray-700 dark:text-slate-300">{`Em uso no hotspot "${state.router.server}".`}</p>
          {!moved && state.config.pix && state.router.old_pages && <Failure>A página no roteador é de uma versão anterior. Atualize-a para a venda por Pix funcionar bem.</Failure>}
          {moved && <Failure>O domínio mudou depois disso. Atualize a página no roteador.</Failure>}
        </>
      ) : !state.enabled ? <p className="text-sm text-gray-500 dark:text-slate-400">Abra e salve a página antes de colocá-la no roteador.</p>
        : servers.length === 0 ? <p className="text-sm text-gray-500 dark:text-slate-400">Crie primeiro a rede de visitantes, na aba Acesso e vouchers. O roteador precisa estar online.</p>
        : null}
      {failure && <Failure>{errorText(failure, 'Não foi possível mudar o roteador.')}</Failure>}
      {canEdit && (
        <div className="flex flex-wrap items-end gap-2">
          {!state.router && servers.length > 1 && (
            <div>
              <label className="label" htmlFor={`${id}-server`}>Hotspot</label>
              <select id={`${id}-server`} className="input" value={chosen} onChange={(e) => setServer(e.target.value)}>
                {servers.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
          )}
          {state.enabled && (state.router || chosen) && (
            <button className="btn-primary" disabled={busy} onClick={() => { remove.reset(); install.mutate(state.router?.server ?? chosen); }}>
              {install.isPending ? 'Aplicando…' : state.router ? 'Atualizar no roteador' : 'Usar no roteador'}
            </button>
          )}
          {state.router && (
            <button className="btn-secondary" disabled={busy} onClick={() => {
              if (window.confirm('Tirar esta página do roteador? Ele volta a mostrar a página que tinha antes.')) { install.reset(); remove.mutate(); }
            }}>{remove.isPending ? 'Tirando…' : 'Tirar do roteador'}</button>
          )}
        </div>
      )}
    </Section>
  );
}
