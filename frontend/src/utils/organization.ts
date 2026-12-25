import type { Organization } from '../services/api';
import { formatPhone } from './siteDetails';
import { LOCALE } from '../i18n/language';

/** ISO 3166-1 alpha-2, as in backend/src/utils/organization.ts. */
const COUNTRY_CODES = (
  'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ '
  + 'DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT '
  + 'JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ '
  + 'OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ '
  + 'UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW').split(' ');

/** Every country with its name in the panel's language, in that order. */
export function countries(): { code: string; name: string }[] {
  const names = new Intl.DisplayNames([LOCALE], { type: 'region' });
  return COUNTRY_CODES.map((code) => ({ code, name: names.of(code) ?? code }))
    .sort((a, b) => a.name.localeCompare(b.name, LOCALE));
}

export const BRAZIL_STATES = 'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ');

const TAX_ID_NAMES = new Map(Object.entries({
  BR: 'CNPJ ou CPF', PT: 'NIF', ES: 'NIF', AO: 'NIF', CV: 'NIF', MZ: 'NUIT', US: 'EIN', AR: 'CUIT', PY: 'RUC', PE: 'RUC',
  EC: 'RUC', UY: 'RUT', CL: 'RUT', BO: 'NIT', CO: 'NIT', MX: 'RFC', VE: 'RIF',
}));

/** What a country calls its tax number, postal code and region. */
export function countryLabels(country: string): { taxId: string; postalCode: string; region: string } {
  return {
    taxId: TAX_ID_NAMES.get(country) ?? 'Identificação fiscal (VAT, Tax ID)',
    postalCode: country === 'BR' ? 'CEP' : country === 'US' ? 'ZIP code' : 'Código postal',
    region: country === 'BR' ? 'Estado (UF)' : 'Estado, província ou região',
  };
}

export const EMPTY_ORGANIZATION: Organization = {
  legal_name: '', trade_name: '', country: 'BR', tax_id: '', state_registration: '',
  postal_code: '', street: '', number: '', complement: '', district: '', city: '', region: '',
  phone: '', email: '', website: '',
  coordinator_name: '', coordinator_whatsapp: '', support_name: '', support_whatsapp: '', offline_alerts: true,
};

/** 12.ABC.345/01DE-35 or 123.456.789-09. */
export function formatBrazilTaxId(id: string): string {
  if (id.length === 14) return `${id.slice(0, 2)}.${id.slice(2, 5)}.${id.slice(5, 8)}/${id.slice(8, 12)}-${id.slice(12)}`;
  if (id.length === 11) return `${id.slice(0, 3)}.${id.slice(3, 6)}.${id.slice(6, 9)}-${id.slice(9)}`;
  return id;
}

/** The saved record as people write it, for the form. */
export function organizationForm(saved: Organization | null): Organization {
  if (!saved) return EMPTY_ORGANIZATION;
  const brazil = saved.country === 'BR';
  return {
    ...EMPTY_ORGANIZATION, ...saved,
    tax_id: brazil ? formatBrazilTaxId(saved.tax_id) : saved.tax_id,
    postal_code: brazil ? saved.postal_code.replace(/^(\d{5})(\d{3})$/, '$1-$2') : saved.postal_code,
    phone: formatPhone(saved.phone),
    coordinator_whatsapp: formatPhone(saved.coordinator_whatsapp), support_whatsapp: formatPhone(saved.support_whatsapp),
  };
}

/** The eight digits of a complete CEP, or null while it is being typed. */
export function completeCep(text: string): string | null {
  const digits = text.replace(/[\s.-]/g, '');
  return /^\d{8}$/.test(digits) ? digits : null;
}

type CepAddress = Pick<Organization, 'street' | 'district' | 'city' | 'region'>;

/**
 * The form with a looked-up address. Small towns have one CEP and so no street
 * or district; what was typed there stays, unless it came from the CEP before.
 */
export function withCepAddress(form: Organization, found: CepAddress, previous: CepAddress | null): Organization {
  return {
    ...form,
    street: found.street || (form.street === previous?.street ? '' : form.street),
    district: found.district || (form.district === previous?.district ? '' : form.district),
    city: found.city, region: found.region,
  };
}
