import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { Check, History, Link2, Send, Trash2 } from 'lucide-react';
import { infobipApi, type SmsRecord, type SmsSettingsData } from '../../services/api';
import { useDateTimeFormat } from '../../hooks/useDateTimeFormat';
import { formatPhone } from '../../utils/siteDetails';
import { Failure, Section } from './WhatsAppSettings';

const KINDS: Record<SmsRecord['kind'], string> = {
  test: 'Mensagem de teste', verify: 'Confirmação de celular', recover: 'Recuperação de senha', login: 'Segundo fator',
};
const STATES: Record<SmsRecord['status'], { label: string; style: string }> = {
  sent: { label: 'Aceito pela Infobip', style: 'bg-amber-100 dark:bg-amber-900/30 text-amber-800 dark:text-amber-300' },
  delivered: { label: 'Entregue', style: 'bg-green-100 dark:bg-green-900/30 text-green-800 dark:text-green-300' },
  failed: { label: 'Falhou', style: 'bg-red-100 dark:bg-red-900/30 text-red-800 dark:text-red-300' },
};

function Connection({ data, isAdmin }: { data: SmsSettingsData; isAdmin: boolean }) {
  const qc = useQueryClient();
  const [form, setForm] = useState({ base_url: data.base_url, api_key: data.api_key, sender: data.sender, daily_limit: String(data.daily_limit) });
  const refresh = () => Promise.all([
    qc.invalidateQueries({ queryKey: ['sms'] }), qc.invalidateQueries({ queryKey: ['my-code-phone'] }), qc.invalidateQueries({ queryKey: ['login-hints'] }),
  ]);
  const save = useMutation({ meta: { inlineError: true }, mutationFn: () => infobipApi.save({ ...form, daily_limit: Number(form.daily_limit) }), onSuccess: refresh });
  const remove = useMutation({ meta: { inlineError: true }, mutationFn: () => infobipApi.remove(), onSuccess: refresh });
  const dirty = form.base_url !== data.base_url || form.api_key !== data.api_key || form.sender !== data.sender || form.daily_limit !== String(data.daily_limit);
  const filled = !!form.base_url.trim() && !!form.api_key.trim() && !!form.sender.trim() && !!form.daily_limit;

  return (
    <Section icon={Link2} title="Conexão" hint="sua conta na Infobip" action={data.configured && (
      <span className="text-xs text-green-600 dark:text-green-400 flex items-center gap-1"><Check className="w-3.5 h-3.5" />Configurado</span>
    )}>
      <p className="text-sm text-gray-600 dark:text-slate-300">
        O SMS envia os códigos de acesso: recuperação de senha e segundo fator. Cada usuário cadastra o próprio celular em Minha senha. A Infobip cobra por mensagem.
      </p>
      <fieldset disabled={!isAdmin} className="space-y-3 min-w-0">
        <div>
          <label className="label" htmlFor="sms-url">Endereço da API (Base URL)</label>
          <input id="sms-url" className="input w-full font-mono text-sm" value={form.base_url} onChange={(e) => setForm({ ...form, base_url: e.target.value })} placeholder="https://xxxxx.api.infobip.com" />
          <p className="mt-1 text-xs text-gray-500 dark:text-slate-400">
            Cada conta tem o seu. Ele aparece junto da chave em <a className="text-blue-600 dark:text-blue-400 hover:underline" href="https://portal.infobip.com" target="_blank" rel="noreferrer">portal.infobip.com</a>.
          </p>
        </div>
        <div>
          <label className="label" htmlFor="sms-key">API key</label>
          <input id="sms-key" type="password" autoComplete="new-password" className="input w-full font-mono text-sm" value={form.api_key} onChange={(e) => setForm({ ...form, api_key: e.target.value })} />
          <p className="mt-1 text-xs text-gray-500 dark:text-slate-400">Crie uma chave só para o painel, com permissão de enviar SMS (sms:message:send). Ela fica criptografada.</p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="sms-sender">Remetente</label>
            <input id="sms-sender" className="input w-full font-mono text-sm" value={form.sender} onChange={(e) => setForm({ ...form, sender: e.target.value })} placeholder="ServiceSMS" />
            <p className="mt-1 text-xs text-gray-500 dark:text-slate-400">O remetente liberado na sua conta. No Brasil, um nome sem registro é trocado por um número curto.</p>
          </div>
          <div>
            <label className="label" htmlFor="sms-limit">Limite de SMS por dia</label>
            <input id="sms-limit" type="number" min={1} max={10000} className="input w-full" value={form.daily_limit} onChange={(e) => setForm({ ...form, daily_limit: e.target.value })} />
            <p className="mt-1 text-xs text-gray-500 dark:text-slate-400">Protege a sua conta contra gastos inesperados.</p>
          </div>
        </div>
        {(save.error || remove.error) && <Failure error={save.error ?? remove.error} />}
        <div className="flex items-center gap-2">
          {data.configured && (
            <button type="button" className="p-1.5 text-gray-400 hover:text-red-600" title="Remover o SMS" onClick={() => { if (confirm('Remover o SMS? A chave da Infobip é apagada do painel.')) remove.mutate(); }}><Trash2 className="w-4 h-4" /></button>
          )}
          <button type="button" className="btn-primary ml-auto" disabled={!dirty || !filled || save.isPending} onClick={() => save.mutate()}>{save.isPending ? 'Saving…' : 'Save connection'}</button>
        </div>
      </fieldset>
    </Section>
  );
}

function Test() {
  const qc = useQueryClient();
  const [phone, setPhone] = useState('');
  const test = useMutation({ meta: { inlineError: true }, mutationFn: () => infobipApi.test(phone), onSettled: () => qc.invalidateQueries({ queryKey: ['sms', 'messages'] }) });
  return (
    <Section icon={Send} title="Enviar teste" hint="manda um SMS agora">
      <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); test.mutate(); }}>
        <div className="flex-1 min-w-48">
          <label className="label" htmlFor="sms-test">Celular</label>
          <input id="sms-test" type="tel" className="input w-full" value={phone} onChange={(e) => { setPhone(e.target.value); test.reset(); }} placeholder="65 99999-1234" />
        </div>
        <button type="submit" className="btn-primary" disabled={!phone.trim() || test.isPending}>{test.isPending ? 'Enviando…' : 'Enviar teste'}</button>
      </form>
      {test.error && <Failure error={test.error} />}
      {test.isSuccess && <p className="text-xs text-green-600 dark:text-green-400">A Infobip aceitou o SMS. A entrega aparece no histórico abaixo.</p>}
    </Section>
  );
}

function Messages() {
  const { formatDateTime } = useDateTimeFormat();
  const { data: rows, isError } = useQuery({ queryKey: ['sms', 'messages'], queryFn: () => infobipApi.messages().then((r) => r.data), refetchInterval: 15_000 });
  return (
    <Section icon={History} title="History" hint="os últimos 20, sem o texto e sem o número completo">
      {isError && <Failure>Could not load the history.</Failure>}
      {rows?.length === 0 && <p className="text-sm text-gray-500 dark:text-slate-400">Nenhum SMS enviado ainda.</p>}
      {!!rows?.length && (
        <div className="divide-y divide-gray-100 dark:divide-slate-700/50 -my-2">
          {rows.map((m) => (
            <div key={m.id} className="py-2.5 flex flex-wrap items-start gap-x-3 gap-y-1">
              <span className={clsx('text-xs px-1.5 py-0.5 rounded font-medium', STATES[m.status].style)}>{STATES[m.status].label}</span>
              <div className="min-w-0 flex-1">
                <p className="text-sm text-gray-900 dark:text-white">{KINDS[m.kind]}</p>
                {m.last_error && <p className="text-xs mt-0.5 text-red-600 dark:text-red-400">{m.last_error}</p>}
              </div>
              <div className="text-xs text-gray-500 dark:text-slate-400 text-right">
                <div>{formatPhone(m.phone)}</div>
                <div>{formatDateTime(m.created_at)}</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </Section>
  );
}

/** Settings → SMS: the Infobip account that sends the sign-in codes (iTiger). */
export default function SmsSettings({ isAdmin }: { isAdmin: boolean }) {
  const { data, isError } = useQuery({ queryKey: ['sms', 'settings'], queryFn: () => infobipApi.get().then((r) => r.data) });
  if (isError) return <Failure>Não foi possível carregar o SMS.</Failure>;
  if (!data) return null;
  return (
    <div className="max-w-3xl space-y-4">
      <Connection key={JSON.stringify(data)} data={data} isAdmin={isAdmin} />
      {data.configured && isAdmin && <Test />}
      {data.configured && <Messages />}
    </div>
  );
}
