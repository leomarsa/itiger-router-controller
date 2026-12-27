import { useEffect, useState, type FormEvent } from 'react';
import { AlertCircle, Smartphone } from 'lucide-react';
import { phoneCodeApi, type CodeChannel, type PhoneCodeLogin } from '../../services/api';
import type { User } from '../../types';
import { onlyDigits, publicStyles, serverError } from './publicStyles';

/** After the password: the code sent to the person's phone (iTiger). */
export default function PhoneCodeStep({ login, isDark, onBack, onDone }: {
  login: PhoneCodeLogin; isDark: boolean; onBack: (message?: string) => void; onDone: (token: string, user: User) => void;
}) {
  const s = publicStyles(isDark);
  const [code, setCode] = useState('');
  const [channel, setChannel] = useState(login.code_channel);
  const [error, setError] = useState(login.code_error ?? '');
  const [sent, setSent] = useState(!login.code_error);
  // A backup code, for when no code can be sent or the phone is gone.
  const [backup, setBackup] = useState(false);
  const [busy, setBusy] = useState(false);
  // The server keeps the same code for a minute, so asking sooner does nothing.
  const [wait, setWait] = useState(login.code_error ? 0 : 60);

  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  const failed = (err: unknown, fallback: string) => {
    if ((err as { response?: { data?: { code?: string } } })?.response?.data?.code === 'login_expired') onBack(serverError(err, fallback));
    else setError(serverError(err, fallback));
  };

  const send = async (by: CodeChannel) => {
    setBusy(true);
    setError('');
    try {
      await phoneCodeApi.send(login.code_token, by);
      setChannel(by);
      setSent(true);
      setCode('');
      setWait(60);
    } catch (err) {
      failed(err, 'Não foi possível enviar o código. Tente de novo.');
    } finally {
      setBusy(false);
    }
  };

  const verify = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const { data } = await phoneCodeApi.verify(login.code_token, code);
      onDone(data.token, data.user);
    } catch (err) {
      setCode('');
      failed(err, 'Não foi possível conferir o código. Tente de novo.');
    } finally {
      setBusy(false);
    }
  };

  const other: CodeChannel = channel === 'sms' ? 'whatsapp' : 'sms';
  return (
    <form onSubmit={verify} className="space-y-4">
      {sent && !backup && (
        <p className={s.note}>
          <Smartphone className="w-4 h-4 flex-shrink-0 mt-0.5" />
          <span>{channel === 'sms' ? 'Enviamos um código por SMS para o celular com final' : 'Enviamos um código pelo WhatsApp para o celular com final'} {login.code_phone}.</span>
        </p>
      )}
      <div>
        <label className={s.label} htmlFor="phone-code">{backup ? 'Código reserva' : 'Código de 6 números'}</label>
        {backup ? (
          <input
            key="backup" id="phone-code" type="text" autoComplete="off" autoCapitalize="characters" autoFocus placeholder="XXXX-XXXX-XXXX" maxLength={20}
            className={`${s.input} text-center font-mono`} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())}
          />
        ) : (
          <input
            key="phone" id="phone-code" type="text" inputMode="numeric" autoComplete="one-time-code" autoFocus placeholder="000000"
            className={`${s.input} ${s.code}`} value={code} onChange={(e) => setCode(onlyDigits(e.target.value))}
          />
        )}
      </div>
      {error && <p role="alert" className={s.error}><AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" /><span>{error}</span></p>}
      <button type="submit" className={s.button} disabled={busy || (backup ? code.replace(/[\s-]/g, '').length !== 12 : code.length !== 6)}>Entrar</button>
      <div className="flex flex-col items-center gap-2">
        {!backup && login.code_channels[channel] && (
          <button type="button" className={s.link} disabled={busy || wait > 0} onClick={() => void send(channel)}>
            {wait > 0 ? <>Enviar outro código em {wait} s</> : 'Enviar outro código'}
          </button>
        )}
        {!backup && login.code_channels[other] && (
          <button type="button" className={s.link} disabled={busy} onClick={() => void send(other)}>
            {other === 'sms' ? 'Receber por SMS' : 'Receber pelo WhatsApp'}
          </button>
        )}
        <button type="button" className={s.link} onClick={() => { setBackup(!backup); setCode(''); setError(''); }}>{backup ? 'Usar o código do celular' : 'Usar um código reserva'}</button>
        <button type="button" className={s.link} onClick={() => onBack()}>Voltar ao login</button>
      </div>
    </form>
  );
}
