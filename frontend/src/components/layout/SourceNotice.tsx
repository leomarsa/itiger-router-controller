import { SOURCE_URL, UPSTREAM_URL } from '../../brand';

/** The offer of the source code that the AGPL asks for (section 13), and the credit. */
export default function SourceNotice({ className = '', short }: { className?: string; short?: boolean }) {
  const link = 'underline hover:no-underline';
  if (short) {
    return (
      <p className={`text-[10.5px] leading-snug ${className}`}>
        AGPLv3 · <a href={SOURCE_URL} target="_blank" rel="noopener noreferrer" className={link}>Código-fonte</a> · Baseado no{' '}
        <a href={UPSTREAM_URL} target="_blank" rel="noopener noreferrer" className={link}>mikrotik-manager</a>
      </p>
    );
  }
  return (
    <p className={`text-[11px] leading-snug ${className}`}>
      Software livre (AGPLv3), sem garantia.{' '}
      <a href={SOURCE_URL} target="_blank" rel="noopener noreferrer" className={link}>Código-fonte</a>. Baseado no{' '}
      <a href={UPSTREAM_URL} target="_blank" rel="noopener noreferrer" className={link}>mikrotik-manager</a>, da 2GT Media Group LLC.
      Sem vínculo com a MikroTik.
    </p>
  );
}
