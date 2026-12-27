/** The look of the fields on the pages outside the app (login, recovery). */
export const publicStyles = (isDark: boolean) => ({
  label: `block text-sm font-medium mb-1.5 ${isDark ? 'text-slate-300' : 'text-slate-600'}`,
  input: `w-full px-3 py-2 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-colors ${
    isDark ? 'bg-slate-800/80 border border-slate-600 text-white placeholder-slate-500' : 'bg-white/80 border border-slate-300 text-slate-800 placeholder-slate-400'}`,
  code: 'text-center text-xl tracking-[0.4em] font-mono',
  note: `flex items-start gap-2 p-3 rounded-lg text-sm border ${isDark ? 'bg-blue-900/30 border-blue-700/50 text-blue-300' : 'bg-blue-50 border-blue-200 text-blue-700'}`,
  error: `flex items-start gap-2 p-3 rounded-lg text-sm border ${isDark ? 'bg-red-900/30 border-red-700/50 text-red-300' : 'bg-red-50 border-red-200 text-red-600'}`,
  link: `text-sm disabled:opacity-60 ${isDark ? 'text-slate-400 hover:text-slate-200' : 'text-slate-500 hover:text-slate-700'}`,
  button: 'w-full flex items-center justify-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 disabled:cursor-not-allowed text-white font-medium rounded-lg transition-colors',
});

export const onlyDigits = (text: string): string => text.replace(/\D/g, '').slice(0, 6);
export const serverError = (err: unknown, fallback: string): string =>
  (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? fallback;
