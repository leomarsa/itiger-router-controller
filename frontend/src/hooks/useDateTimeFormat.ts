import { useMemo } from 'react';
import { useTimeFormatPreferences } from './useTimeFormatPreferences';
import { createDateTimeFormat, resolveTimeFormat } from '../utils/dateTimeFormat';
import { LOCALE } from '../i18n/language';

/** Subscribe each view so changing the preference updates its timestamps. */
export function useDateTimeFormat() {
  const { effectiveTimeFormat: timeFormat } = useTimeFormatPreferences();
  const formatters = useMemo(() => createDateTimeFormat(resolveTimeFormat(timeFormat), LOCALE), [timeFormat]);
  return { ...formatters, timeFormat };
}
