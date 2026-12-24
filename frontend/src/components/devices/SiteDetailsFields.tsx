import { useId, useState, type ReactNode } from 'react';
import { Loader2, MapPin, Search } from 'lucide-react';
import clsx from 'clsx';
import PinPicker from '../common/PinPicker';
import { formatCoords, geocodeAddress, parseCoords } from '../../utils/geocode';
import { siteDetailsErrors, type SiteDetailsForm } from '../../utils/siteDetails';

interface Props {
  value: SiteDetailsForm;
  onChange: (patch: Partial<SiteDetailsForm>) => void;
  /** As it was when the form opened, to tell when the address has moved away from its position. */
  saved: SiteDetailsForm;
  mapsEnabled: boolean;
  /** The site's address, used while the device has none of its own. */
  siteAddress?: string;
}

/** Address, position and contact of the place a device is installed. All optional. */
export default function SiteDetailsFields({ value, onChange, saved, mapsEnabled, siteAddress }: Props) {
  const id = useId();
  const [showMap, setShowMap] = useState(false);
  const [finding, setFinding] = useState(false);
  const [findError, setFindError] = useState('');
  const errors = siteDetailsErrors(value);
  const parsed = parseCoords(value.coords);
  const pin = parsed && !('empty' in parsed) ? parsed : null;
  const address = value.address.trim();
  const positionMayBeOld = !!pin && !!address && address !== saved.address.trim() && value.coords === saved.coords;

  const find = async () => {
    setFinding(true);
    setFindError('');
    const found = await geocodeAddress(address);
    setFinding(false);
    if (found) onChange({ coords: formatCoords(found.lat, found.lng) });
    else setFindError('Endereço não encontrado. Tente só rua, cidade e estado, ou escolha o ponto no mapa.');
  };

  const field = (key: keyof SiteDetailsForm, label: string, props: React.InputHTMLAttributes<HTMLInputElement>, below?: ReactNode) => (
    <>
      <label className="label" htmlFor={`${id}-${key}`}>{label}</label>
      <input
        id={`${id}-${key}`}
        className={clsx('input', errors[key] && 'border-red-400 dark:border-red-500')}
        value={value[key]}
        onChange={(e) => onChange({ [key]: e.target.value })}
        aria-invalid={!!errors[key]}
        {...props}
      />
      {errors[key] && <p className="text-[11px] text-red-500 mt-1">{errors[key]}</p>}
      {below}
    </>
  );

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <div className="sm:col-span-2">
        {field('address', 'Endereço', {
          maxLength: 500, placeholder: siteAddress ? `Do site: ${siteAddress}` : 'Rua, número, bairro, cidade, estado',
        }, siteAddress && !address
          ? <p className="text-[11px] text-gray-400 mt-1">Em branco, vale o endereço do site.</p> : null)}
      </div>
      <div className="sm:col-span-2">
        {field('coords', 'Coordenadas (latitude, longitude)', { placeholder: '-15.6010, -56.0974' })}
        {mapsEnabled && (
          <div className="flex flex-wrap items-center gap-2 mt-2">
            <button type="button" className="btn-secondary text-xs py-1 flex items-center gap-1" onClick={() => setShowMap((v) => !v)}>
              <MapPin className="w-3.5 h-3.5" /> {showMap ? 'Ocultar mapa' : 'Escolher no mapa'}
            </button>
            <button type="button" className="btn-secondary text-xs py-1 flex items-center gap-1" disabled={!address || finding} onClick={find}>
              {finding ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />} Localizar pelo endereço
            </button>
          </div>
        )}
        {findError && <p role="status" className="text-[11px] text-amber-600 dark:text-amber-400 mt-1">{findError}</p>}
        {positionMayBeOld && (
          <p className="text-[11px] text-amber-600 dark:text-amber-400 mt-1">
            O endereço mudou, mas as coordenadas continuam as de antes. Confira ou apague.
          </p>
        )}
        {mapsEnabled && showMap && (
          <div className="mt-2">
            <PinPicker value={pin} zoom={16} label="Clique no mapa para marcar o local do equipamento"
              onPick={(lat, lng) => onChange({ coords: formatCoords(lat, lng) })} />
          </div>
        )}
      </div>
      <div className="sm:col-span-2">
        {field('contactName', 'Contato no local', { maxLength: 120, placeholder: 'Nome da pessoa', autoComplete: 'off' })}
      </div>
      <div>
        {field('whatsapp', 'WhatsApp do contato', { type: 'tel', maxLength: 40, placeholder: '65 99999-1234', autoComplete: 'off' })}
      </div>
      <div>
        {field('email', 'E-mail do contato', { inputMode: 'email', maxLength: 254, placeholder: 'nome@empresa.com.br', autoComplete: 'off' })}
      </div>
    </div>
  );
}
