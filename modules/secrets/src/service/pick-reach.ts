import type { Reach } from '@heynixie/kernel';
import type { Binding } from '../types.ts';

interface ReachParts extends Pick<Reach, 'coveredBy'> {
  readonly origin: string;
  readonly sites: Pick<Binding, 'origins'>;
  readonly within: string | undefined;
}

// How a sign-in reaches one of its provider's addresses. The private range counts only on a host that
// the sites name, so a server at home can't send nixie to another machine there.
export function pickReach(parts: ReachParts): Reach {
  const host = new URL(parts.origin).hostname;

  const isNamed = parts.sites.origins.some((site) => new URL(site).hostname === host);

  return {
    origin: parts.origin,
    ...(parts.within === undefined || !isNamed ? {} : { within: parts.within }),
    ...(parts.coveredBy === undefined ? {} : { coveredBy: parts.coveredBy }),
  };
}
