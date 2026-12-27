import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, CheckCircle, Eye, EyeOff, KeyRound, Smartphone } from 'lucide-react';
import { phoneCodeApi } from '../services/api';
import { answerLoginChallenge } from '../utils/loginChallenge';
import { useHumanCheck } from '../hooks/useHumanCheck';
import { useThemeStore } from '../store/themeStore';
import CircuitBackground from '../components/CircuitBackground';
import ServerOnline, { useCodeStatus } from '../components/auth/ServerOnline';
import HumanCheck from '../components/auth/HumanCheck';
import { onlyDigits, publicStyles, serverError } from '../components/auth/publicStyles';

/**
 * A new password with a code sent to the phone (iTiger). The page never says
 * whether the account exists or has a phone: anyone can open it.
 */
export default function RecoverPasswordPage() {
  const isDark = useThemeStore((s) => s.theme) === 'dark';
  const s = publicStyles(isDark);
  const [step, setStep] = useState<'user' | 'code' | 'done'>('user');
  const [username, setUsername] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirmed, setConfirmed] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const codeStatus = useCodeStatus();
  const human = useHumanCheck(step === 'user' && !busy);

  const ask = async (e: FormEvent) => {
    e.preventDefault();
    if (!human.answer) return;
    setBusy(true);
    setError('');
    try {
      await phoneCodeApi.recover(username, { challenge: await answerLoginChallenge(username), question: human.answer });
      setStep('code');
    } catch (err) {
      setError(serverError(err, 'Não foi possível pedir o código. Tente de novo.'));
      human.renew();
    } finally {
      setBusy(false);
    }
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (password !== confirmed) { setError('As senhas não são iguais.'); return; }
    setBusy(true);
    setError('');
    try {
      await phoneCodeApi.newPassword(username, code, password);
      setStep('done');
    } catch (err) {
      setError(serverError(err, 'Não foi possível trocar a senha. Tente de novo.'));
    } finally {
      setBusy(false);
    }
  };

  const failure = error && <p role="alert" className={s.error}><AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" /><span>{error}</span></p>;

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-4 relative overflow-hidden" style={{ backgroundColor: isDark ? '#040c07' : '#e8f2f7' }}>
      <CircuitBackground theme={isDark ? 'dark' : 'light'} />
      <div className="w-full max-w-sm relative z-10">
        <div className="flex flex-col items-center mb-8">
          <img src="/logo-light.svg" alt="" className="w-16 h-16 mb-4" />
          <h1 className={`text-2xl font-bold ${isDark ? 'text-white' : 'text-slate-800'}`}>Mikrotik Manager</h1>
        </div>
        <div className={`backdrop-blur-sm rounded-xl shadow-2xl p-6 space-y-4 ${isDark ? 'bg-slate-900/80 border border-slate-700/60' : 'bg-white/75 border border-slate-300/60'}`}>
          <h2 className={`text-lg font-semibold flex items-center gap-2 ${isDark ? 'text-white' : 'text-slate-800'}`}>
            <KeyRound className="w-5 h-5 text-blue-500" /> Recuperar a senha
          </h2>

          {step === 'user' && (
            <form onSubmit={ask} className="space-y-4">
              <p className={`text-sm ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>Enviamos um código para o celular que você confirmou em Minha senha.</p>
              <div>
                <label className={s.label} htmlFor="recover-user">Usuário</label>
                <input id="recover-user" className={s.input} value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoFocus />
              </div>
              <HumanCheck check={human} isDark={isDark} />
              {failure}
              <ServerOnline status={codeStatus} isDark={isDark} />
              <button type="submit" className={s.button} disabled={busy || !username || !human.answer || !codeStatus?.online}>{busy ? 'Pedindo o código…' : 'Receber o código'}</button>
            </form>
          )}

          {step === 'code' && (
            <form onSubmit={save} className="space-y-4">
              <p className={s.note}>
                <Smartphone className="w-4 h-4 flex-shrink-0 mt-0.5" />
                <span>Se esta conta tem um celular para recuperar a senha, o código chega em instantes. Se não chegar, peça a um administrador uma senha nova.</span>
              </p>
              <input type="hidden" name="username" value={username} autoComplete="username" />
              <div>
                <label className={s.label} htmlFor="recover-code">Código de 6 números</label>
                <input id="recover-code" type="text" inputMode="numeric" autoComplete="one-time-code" autoFocus placeholder="000000"
                       className={`${s.input} ${s.code}`} value={code} onChange={(e) => setCode(onlyDigits(e.target.value))} />
              </div>
              <div>
                <label className={s.label} htmlFor="recover-new">Nova senha</label>
                <div className="relative">
                  <input id="recover-new" type={show ? 'text' : 'password'} className={`${s.input} pr-10`} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
                  <button type="button" onClick={() => setShow(!show)} aria-label={show ? 'Hide passwords' : 'Show passwords'}
                          className={`absolute right-2.5 top-1/2 -translate-y-1/2 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                    {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <p className={`mt-1 text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>Pelo menos 10 caracteres, com uma letra e um número.</p>
              </div>
              <div>
                <label className={s.label} htmlFor="recover-again">Repita a nova senha</label>
                <input id="recover-again" type={show ? 'text' : 'password'} className={s.input} value={confirmed} onChange={(e) => setConfirmed(e.target.value)} autoComplete="new-password" />
              </div>
              {failure}
              <button type="submit" className={s.button} disabled={busy || code.length !== 6 || !password || !confirmed}>Trocar a senha</button>
              <p className="text-center">
                <button type="button" className={s.link} onClick={() => { setStep('user'); setCode(''); setError(''); human.renew(); }}>Pedir outro código</button>
              </p>
            </form>
          )}

          {step === 'done' && (
            <p className={`flex items-start gap-2 text-sm ${isDark ? 'text-green-400' : 'text-green-700'}`}>
              <CheckCircle className="w-4 h-4 flex-shrink-0 mt-0.5" /><span>Senha trocada. Entre com a senha nova.</span>
            </p>
          )}
          <p className="text-center"><Link to="/login" className={s.link}>Voltar ao login</Link></p>
        </div>
      </div>
    </div>
  );
}
