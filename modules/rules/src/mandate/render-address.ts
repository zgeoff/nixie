import { normalizeHost } from '../match/normalize-host.ts';
import { renderCodePoint } from './render-code-point.ts';

// An address that can't pass for another one. A letter of another alphabet can look like an English one,
// so such a letter before the @ shows as its code, and such a domain has its ASCII form beside it. A
// domain that has none, such as one with a * inside a label, shows its codes too.
export function renderAddress(address: string, renderValue: (text: string) => string): string {
  const at = address.lastIndexOf('@');
  const name = renderCodes(address.slice(0, at + 1));
  const domain = address.slice(at + 1);
  const ascii = normalizeHost(domain);

  if (ascii === domain || renderCodes(ascii) !== ascii) {
    return renderValue(`${name}${renderCodes(domain)}`);
  }

  return `${renderValue(`${name}${domain}`)} (${renderValue(ascii)})`;
}

const BEYOND_ASCII = /[^ -~]/gu;

function renderCodes(text: string): string {
  return text.replaceAll(BEYOND_ASCII, (letter) => renderCodePoint(letter));
}
