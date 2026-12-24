import { useQuery } from '@tanstack/react-query';
import { settingsApi } from '../services/api';

/**
 * Whether map tiles and address lookups, both third-party requests, are
 * allowed (#106). Off until settings have loaded, so a Dark Site install never
 * makes one before its setting is known.
 */
export function useMapsEnabled(): boolean {
  const { data: settings } = useQuery({
    queryKey: ['app-settings'],
    queryFn: () => settingsApi.get().then((r) => r.data),
    staleTime: 300_000,
  });
  return settings !== undefined && settings['maps_enabled'] !== false;
}
