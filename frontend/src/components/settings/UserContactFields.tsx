import { contactErrors } from '../../utils/siteDetails';

/** A user's WhatsApp and email, both optional. */
export default function UserContactFields({ value, sso = false, onChange }: {
  value: { whatsapp: string; email: string };
  /** The email comes from SSO, so it is only shown. */
  sso?: boolean;
  onChange: (c: { whatsapp?: string; email?: string }) => void;
}) {
  const errors = contactErrors(value);
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <label className="block min-w-0">
        <span className="label">WhatsApp (opcional)</span>
        <input type="tel" className="input" value={value.whatsapp} placeholder="65 99999-1234" autoComplete="off"
          onChange={(e) => onChange({ whatsapp: e.target.value })} />
        {errors.whatsapp && <span className="block text-xs text-amber-600 mt-1">{errors.whatsapp}</span>}
      </label>
      <label className="block min-w-0">
        <span className="label">E-mail (opcional)</span>
        <input type="email" className="input" value={value.email} placeholder="nome@empresa.com.br" autoComplete="off" disabled={sso}
          onChange={(e) => onChange({ email: e.target.value })} />
        {sso && <span className="block text-xs text-gray-400 mt-1">Vem do SSO.</span>}
        {errors.email && !sso && <span className="block text-xs text-amber-600 mt-1">{errors.email}</span>}
      </label>
    </div>
  );
}
