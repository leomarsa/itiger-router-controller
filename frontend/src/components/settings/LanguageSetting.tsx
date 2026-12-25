import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, Languages } from 'lucide-react';
import clsx from 'clsx';
import { languageQueryKey, useLanguagePreference } from '../../hooks/useAccountLanguage';
import { useIsFleetAdmin } from '../../hooks/useCanWrite';
import { LANGUAGE, showLanguage, type Language } from '../../i18n/language';
import { authApi, settingsApi } from '../../services/api';
import { useAuthStore } from '../../store/authStore';

/** Drawn, because Windows has no flag emoji. */
const FLAGS: Record<Language, React.ReactNode> = {
  'pt-BR': (
    <>
      <path fill="#009739" d="M0 0h22v16H0z" /><path fill="#fedd00" d="M11 1.8 20 8l-9 6.2L2 8z" /><circle cx="11" cy="8" r="3.7" fill="#012169" />
      <path d="M7.5 7.2c2.6-.5 5.1.1 7 1.9" fill="none" stroke="#fff" strokeWidth=".9" />
    </>
  ),
  en: (
    <>
      <path fill="#fff" d="M0 0h22v16H0z" />
      <path fill="#b22234" d="M0 0h22v1.23H0zM0 2.46h22v1.23H0zM0 4.92h22v1.23H0zM0 7.38h22v1.23H0zM0 9.85h22v1.23H0zM0 12.31h22v1.23H0zM0 14.77h22v1.23H0z" />
      <path fill="#3c3b6e" d="M0 0h10v8.62H0z" />
      <g fill="#fff">{[1.5, 4.3, 7.1].flatMap((y) => [1.6, 3.9, 6.2, 8.5].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r=".55" />))}</g>
    </>
  ),
};

/** Each in its own language, so whoever needs it can read it. */
const CHOICES: { id: Language; name: string }[] = [{ id: 'pt-BR', name: 'Português (Brasil)' }, { id: 'en', name: 'English' }];

export default function LanguageSetting() {
  const isAdmin = useIsFleetAdmin();
  const userId = useAuthStore((s) => s.user?.id);
  const queryClient = useQueryClient();
  const { data } = useLanguagePreference();
  const mine = useMutation({
    meta: { inlineError: true },
    mutationFn: (language: Language) => authApi.setLanguage(language),
    onSuccess: (response, language) => {
      queryClient.setQueryData(languageQueryKey(userId), response.data);
      showLanguage(language);
    },
  });
  const company = useMutation({
    meta: { inlineError: true },
    // Whoever changes the company's keeps the language on their own screen.
    mutationFn: async (language: Language) => {
      if (data?.language === null) await authApi.setLanguage(LANGUAGE);
      await settingsApi.update({ language_default: language });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: languageQueryKey(userId) });
      void queryClient.invalidateQueries({ queryKey: ['whatsapp'] });
    },
  });

  return (
    <div className="card p-5 space-y-4">
      <div>
        <h3 className="font-semibold text-gray-900 dark:text-white flex items-center gap-2"><Languages className="w-4 h-4 text-blue-500" />Idioma</h3>
        <p className="mt-1 text-xs text-gray-500 dark:text-slate-400">O idioma do painel para a sua conta, em qualquer navegador. A página recarrega ao trocar.</p>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2" role="group" aria-label="Idioma">
        {CHOICES.map((c) => (
          <button key={c.id} type="button" lang={c.id} aria-pressed={LANGUAGE === c.id} disabled={mine.isPending} onClick={() => mine.mutate(c.id)}
            className={clsx('flex items-center gap-3 rounded-lg border px-3 py-2.5 text-sm font-medium text-left transition-colors text-gray-900 dark:text-white',
              LANGUAGE === c.id ? 'border-blue-500 bg-blue-50 dark:bg-blue-900/20' : 'border-gray-200 dark:border-slate-700 hover:bg-gray-50 dark:hover:bg-slate-800')}>
            <svg viewBox="0 0 22 16" className="w-7 h-5 rounded-[3px] flex-shrink-0" aria-hidden="true">{FLAGS[c.id]}</svg>
            <span className="flex-1">{c.name}</span>
            {LANGUAGE === c.id && <Check className="w-4 h-4 text-blue-600 dark:text-blue-400" />}
          </button>
        ))}
      </div>
      {isAdmin && (
        <div>
          <label htmlFor="company-language" className="text-sm font-medium text-gray-700 dark:text-slate-300">Idioma da empresa</label>
          <p className="mt-1 mb-2 text-xs text-gray-500 dark:text-slate-400">Usado nas mensagens de WhatsApp e nas contas que ainda não escolheram um idioma. Textos de mensagem que você editou ficam como estão.</p>
          <select id="company-language" className="input text-sm w-auto" value={company.isPending ? company.variables : data?.company_language ?? 'pt-BR'}
            disabled={!data || company.isPending} onChange={(e) => company.mutate(e.target.value as Language)}>
            {CHOICES.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
      )}
      {(mine.isError || company.isError) && <p role="alert" className="text-xs text-red-600 dark:text-red-400">Não foi possível salvar o idioma. Tente de novo.</p>}
    </div>
  );
}
