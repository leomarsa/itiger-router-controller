import type { ReactNode } from 'react';
import { AUTHOR, AUTHOR_URL, SOURCE_URL, UPSTREAM_URL } from '../../brand';

function Out({ href, children }: { href: string; children: ReactNode }) {
  return <a href={href} target="_blank" rel="noopener noreferrer" className="underline hover:no-underline">{children}</a>;
}

/** The offer of the source code that the AGPL asks for (section 13), and the credits. */
export default function SourceNotice({ className = '', short }: { className?: string; short?: boolean }) {
  const improved = <>Aprimorado por <Out href={AUTHOR_URL}>{AUTHOR}</Out></>;
  if (short) {
    return (
      <p className={`text-[11px] leading-snug ${className}`}>
        AGPLv3 · <Out href={SOURCE_URL}>Código-fonte</Out> · Baseado no <Out href={UPSTREAM_URL}>mikrotik-manager</Out> · {improved}
      </p>
    );
  }
  return (
    <p className={`text-[11px] leading-snug ${className}`}>
      Software livre (AGPLv3), sem garantia. <Out href={SOURCE_URL}>Código-fonte</Out>. Baseado no{' '}
      <Out href={UPSTREAM_URL}>mikrotik-manager</Out>, da 2GT Media Group LLC. {improved}. Sem vínculo com a MikroTik.
    </p>
  );
}
