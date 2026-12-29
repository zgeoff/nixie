import { z } from 'zod';
import { isPrivateSourceRange } from './is-private-source-range.ts';

const ipv4 = z.ipv4();

export function pickSourceWithin(url: URL, within: string | undefined): string | undefined {
  const host = url.hostname;
  const literal = `${host}/32`;

  return (
    within ??
    (ipv4.safeParse(host).success && isPrivateSourceRange(literal, false) ? literal : undefined)
  );
}
