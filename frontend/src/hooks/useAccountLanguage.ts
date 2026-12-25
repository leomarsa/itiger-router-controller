import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { showLanguage, storedLanguage } from '../i18n/language';
import { authApi } from '../services/api';
import { useAuthStore } from '../store/authStore';

export const languageQueryKey = (userId: number | undefined) => ['language-preference', userId] as const;

/** The signed-in account's language and the company's. */
export function useLanguagePreference() {
  const userId = useAuthStore((s) => (s.isAuthenticated ? s.user?.id : undefined));
  // Nothing else answers until the default password is changed.
  const locked = useAuthStore((s) => !!s.user?.must_change_password);
  return useQuery({
    queryKey: languageQueryKey(userId),
    queryFn: () => authApi.language().then((r) => r.data),
    enabled: userId !== undefined && !locked,
    // Once per visit: a page must not reload by itself while someone works in it.
    staleTime: Infinity,
  });
}

/** Shows the account's language after signing in, and the company's before a browser's first sign-in. */
export function useAccountLanguage(): void {
  const signedIn = useAuthStore((s) => s.isAuthenticated);
  const { data: account } = useLanguagePreference();
  const { data: hints } = useQuery({
    queryKey: ['login-hints'],
    queryFn: () => authApi.loginHints().then((r) => r.data),
    enabled: !signedIn && storedLanguage() === null,
    staleTime: 300_000,
  });
  const wanted = signedIn ? account && (account.language ?? account.company_language) : hints?.language;
  useEffect(() => { if (wanted) showLanguage(wanted); }, [wanted]);
}
