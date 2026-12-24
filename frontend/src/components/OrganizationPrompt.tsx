import { useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Building2 } from 'lucide-react';
import { organizationApi } from '../services/api';
import { useIsFleetAdmin } from '../hooks/useCanWrite';

const FORM = '/settings?tab=organization';
const ASKED = 'itiger-organization-asked';

/**
 * Asks a fleet admin for the organization's details while they are missing.
 * After signing in, the dashboard gives way to the form once; from then on a
 * line at the top points to it. Nothing is ever blocked: an install updated
 * from a version without this form keeps working as it did.
 */
export default function OrganizationPrompt() {
  const isAdmin = useIsFleetAdmin();
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const { data } = useQuery({
    queryKey: ['organization'], queryFn: () => organizationApi.get().then((r) => r.data), enabled: isAdmin, staleTime: 60_000,
  });
  const missing = isAdmin && data !== undefined && data.organization === null;

  useEffect(() => {
    if (!missing || pathname !== '/dashboard' || sessionStorage.getItem(ASKED)) return;
    sessionStorage.setItem(ASKED, '1');
    navigate(FORM, { replace: true });
  }, [missing, pathname, navigate]);

  if (!missing) return null;
  const onForm = pathname === '/settings' && new URLSearchParams(search).get('tab') === 'organization';
  return (
    <div className="flex items-center justify-between gap-4 bg-blue-50 dark:bg-blue-900/20 border-b border-blue-200 dark:border-blue-800 px-4 py-2 text-sm text-blue-900 dark:text-blue-100">
      <div className="flex items-center gap-2">
        <Building2 className="w-4 h-4 shrink-0" />
        <span>
          <span className="font-semibold">Cadastre sua organização:</span>{' '}
          com o WhatsApp do coordenador, o sistema tem quem avisar quando um equipamento ficar offline.
        </span>
      </div>
      {!onForm && (
        <Link to={FORM} className="shrink-0 bg-blue-600 hover:bg-blue-700 text-white text-xs px-3 py-1 rounded font-medium">Preencher agora</Link>
      )}
    </div>
  );
}
