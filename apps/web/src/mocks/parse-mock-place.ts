interface MockPlaceKey {
  readonly kind: 'site' | 'address' | 'mail_domain' | 'phone';
  readonly key: string;
  readonly subdomains: boolean;
}

// The mock's reading of the text an add takes, as the host's place patterns read it: `*.host` covers
// subdomains, `@domain` names a mail domain, and a bare host loses its scheme, port and leading www.
export function parseMockPlace(text: string): MockPlaceKey | null {
  const trimmed = text.trim().toLowerCase();

  if (trimmed.startsWith('@')) {
    const domain = trimmed.slice(1);

    return /^[^\s/@:*?#\\]+$/u.test(domain)
      ? { kind: 'mail_domain', key: trimmed, subdomains: false }
      : null;
  }

  if (/^\+\d{6,15}$/u.test(trimmed)) {
    return { kind: 'phone', key: trimmed, subdomains: false };
  }

  if (/^[^@\s/:]+@[^@\s/?#\\]+$/u.test(trimmed)) {
    return { kind: 'address', key: trimmed, subdomains: false };
  }

  const isWild = trimmed.startsWith('*.');

  const host = (isWild ? trimmed.slice(2) : trimmed)
    .replace(/^[a-z]+:\/\//u, '')
    .replace(/[/:?#].*$/u, '')
    .replace(/^www\./u, '');

  if (!/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/u.test(host)) {
    return null;
  }

  return { kind: 'site', key: isWild ? `*.${host}` : host, subdomains: isWild };
}
