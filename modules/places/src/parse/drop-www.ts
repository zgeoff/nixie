import { isPublicSuffix } from './is-public-suffix.ts';

// www.shop.example and shop.example are one place. www stays where the rest is a public suffix.
export function dropWWW(host: string): string {
  const rest = host.startsWith('www.') ? host.slice('www.'.length) : '';

  return rest === '' || isPublicSuffix(rest) ? host : dropWWW(rest);
}
