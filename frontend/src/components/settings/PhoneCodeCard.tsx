import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle, Smartphone } from 'lucide-react';
import { phoneCodeApi, type CodeChannel, type CodeUse } from '../../services/api';
import { formatPhone } from '../../utils/siteDetails';
import { onlyDigits } from '../auth/publicStyles';
import { Failure } from './WhatsAppSettings';

function UseChoice({ value, totpEnabled, onChange }: { value: CodeUse; totpEnabled: boolean; onChange: (use: CodeUse) => void }) {
  return (
    <fieldset className="space-y-1.5 text-sm text-gray-900 dark:text-white">
      <legend className="label">O celular serve para</legend>
      <label className="flex items-start gap-2 cursor-pointer">
        <input type="radio" className="mt-1" checked={value === 'recovery'} onChange={() => onChange('recovery')} />
        <span>Recuperar a senha, se eu esquecer</span>
      </label>
      <label className={`flex items-start gap-2 ${totpEnabled ? 'opacity-60' : 'cursor-pointer'}`}>
        <input type="radio" className="mt-1" checked={value === '2fa'} disabled={totpEnabled} onChange={() => onChange('2fa')} />
        <span>Segundo fator: pedir um código depois da senha</span>
      </label>
      <p className="text-xs text-gray-500 dark:text-slate-400">
        {totpEnabled
          ? 'O aplicativo autenticador já é o seu segundo fator, e o celular fica para recuperar a senha. É a combinação mais segura.'
          : 'É um ou outro: se o mesmo celular fizesse os dois, quem ficasse com o seu chip entraria sem saber a senha. Mais seguro é usar o aplicativo autenticador como segundo fator e o celular para recuperar a senha.'}
      </p>
    </fieldset>
  );
}

/** My account: a phone that receives codes, for recovering the password or as second factor (iTiger). */
export default function PhoneCodeCard({ totpEnabled }: { totpEnabled: boolean }) {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ['my-code-phone'], queryFn: () => phoneCodeApi.mine().then((r) => r.data) });
  const [form, setForm] = useState({ phone: '', password: '' });
  const [picked, setPicked] = useState<CodeChannel | null>(null);
  const [pickedUse, setPickedUse] = useState<CodeUse | null>(null);
  const [step, setStep] = useState<'idle' | 'phone' | 'code'>('idle');
  const [code, setCode] = useState('');

  const [backupCodes, setBackupCodes] = useState<string[] | null>(null);

  const done = async (codes?: string[] | null) => {
    setBackupCodes(codes ?? null);
    setStep('idle');
    setForm({ phone: '', password: '' });
    setCode('');
    setPickedUse(null);
    await qc.invalidateQueries({ queryKey: ['my-code-phone'] });
  };
  const inline = { meta: { inlineError: true } };
  const start = useMutation({ ...inline, mutationFn: (v: { phone: string; channel: CodeChannel; password: string }) => phoneCodeApi.start(v), onSuccess: () => { setCode(''); setStep('code'); } });
  const confirm = useMutation({ ...inline, mutationFn: (use: CodeUse) => phoneCodeApi.confirm(code, use), onSuccess: (r) => done(r.data.backup_codes) });
  const change = useMutation({ ...inline, mutationFn: (use: CodeUse) => phoneCodeApi.setUse(use, form.password), onSuccess: (r) => done(r.data.backup_codes) });
  const remove = useMutation({ ...inline, mutationFn: () => phoneCodeApi.remove(form.password), onSuccess: () => done() });

  if (!data) return null;
  const { sms, whatsapp } = data.channels;
  if (!sms && !whatsapp && !data.phone) return null;
  const channel: CodeChannel = picked ?? (sms ? 'sms' : 'whatsapp');
  // The authenticator app was turned on after the phone became the second factor: it is left to recover the password.
  const use: CodeUse = totpEnabled ? 'recovery' : pickedUse ?? data.use ?? 'recovery';
  const error = [start, confirm, change, remove].find((m) => m.error)?.error;
  const clear = () => [start, confirm, change, remove].forEach((m) => m.reset());

  const password = (
    <div>
      <label className="label" htmlFor="code-password">Sua senha atual</label>
      <input id="code-password" type="password" className="input" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} autoComplete="current-password" />
    </div>
  );

  return (
    <div className="card p-5">
      <h3 className="font-semibold text-gray-900 dark:text-white mb-1 flex items-center gap-2">
        <Smartphone className="w-4 h-4 text-blue-500" /> Celular para códigos
      </h3>
      <p className="text-xs text-gray-500 dark:text-gray-400 mb-4">Receba um código no celular para recuperar a senha ou como segundo fator. É opcional.</p>

      {backupCodes && (
        <div className="mb-4 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20 p-3 space-y-2">
          <p className="text-sm font-medium text-gray-900 dark:text-white">Guarde os seus códigos reserva</p>
          <p className="text-xs text-gray-600 dark:text-slate-300">
            Eles aparecem só agora. Cada um vale uma vez, no lugar do código do celular: use quando o servidor estiver offline ou se você perder o celular. Guarde fora do celular.
          </p>
          <ul className="grid grid-cols-2 gap-x-4 gap-y-1 font-mono text-sm text-gray-900 dark:text-white">{backupCodes.map((c) => <li key={c}>{c}</li>)}</ul>
          <button type="button" className="btn-secondary text-xs" onClick={() => setBackupCodes(null)}>Já guardei</button>
        </div>
      )}

      <div className="space-y-3">
        {data.phone && step === 'idle' && (
          <>
            <p className="flex items-center gap-2 text-sm text-gray-900 dark:text-white">
              <CheckCircle className="w-4 h-4 text-green-500 flex-shrink-0" />
              <span className="font-medium">{formatPhone(data.phone)}</span>
              <span className="text-gray-500 dark:text-slate-400">{data.channel === 'sms' ? 'por SMS' : 'pelo WhatsApp'}</span>
            </p>
            <UseChoice value={use} totpEnabled={totpEnabled} onChange={(v) => { clear(); setPickedUse(v); }} />
            {password}
            {error && <Failure error={error} />}
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-primary" disabled={!form.password || (use === data.use && use !== '2fa') || change.isPending} onClick={() => { clear(); change.mutate(use); }}>
                {use === '2fa' && data.use === '2fa' ? 'Gerar novos códigos reserva' : 'Salvar'}
              </button>
              {(sms || whatsapp) && <button type="button" className="btn-secondary" onClick={() => { clear(); setStep('phone'); }}>Trocar o celular</button>}
              <button type="button" className="btn-danger" disabled={!form.password || remove.isPending} onClick={() => { clear(); remove.mutate(); }}>Remover</button>
            </div>
          </>
        )}

        {(!data.phone || step === 'phone') && step !== 'code' && (
          <>
            <div>
              <label className="label" htmlFor="code-phone">Celular</label>
              <input id="code-phone" type="tel" className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="65 99999-1234" autoComplete="tel" />
            </div>
            {sms && whatsapp && (
              <fieldset className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-gray-900 dark:text-white">
                <legend className="label">Receber os códigos por</legend>
                <label className="flex items-center gap-2 cursor-pointer"><input type="radio" checked={channel === 'sms'} onChange={() => setPicked('sms')} /> SMS</label>
                <label className="flex items-center gap-2 cursor-pointer"><input type="radio" checked={channel === 'whatsapp'} onChange={() => setPicked('whatsapp')} /> WhatsApp</label>
              </fieldset>
            )}
            {password}
            {error && <Failure error={error} />}
            <div className="flex gap-2">
              <button type="button" className="btn-primary" disabled={!form.phone.trim() || !form.password || start.isPending} onClick={() => { clear(); start.mutate({ ...form, channel }); }}>
                {start.isPending ? 'Enviando…' : 'Enviar o código'}
              </button>
              {data.phone && <button type="button" className="btn-secondary" onClick={() => { clear(); setStep('idle'); }}>Cancel</button>}
            </div>
          </>
        )}

        {step === 'code' && (
          <>
            <div>
              <label className="label" htmlFor="code-check">Código de 6 números</label>
              <input id="code-check" type="text" inputMode="numeric" autoComplete="one-time-code" autoFocus placeholder="000000" className="input text-center tracking-widest font-mono text-lg" value={code} onChange={(e) => setCode(onlyDigits(e.target.value))} />
            </div>
            <UseChoice value={use} totpEnabled={totpEnabled} onChange={setPickedUse} />
            {error && <Failure error={error} />}
            <div className="flex gap-2">
              <button type="button" className="btn-primary" disabled={code.length !== 6 || confirm.isPending} onClick={() => { clear(); confirm.mutate(use); }}>Confirmar o celular</button>
              <button type="button" className="btn-secondary" onClick={() => { clear(); setStep(data.phone ? 'idle' : 'phone'); }}>Cancel</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
