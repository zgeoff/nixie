import { findSecretRule } from './find-secret-rule.ts';
import type { AskedAddress, FetchContext, FetchDeps, FetchFault, Hop } from './types.ts';

// Why nixie doesn't go to an address on the way to a page, or null when it may. A secret in the
// address comes first, so nothing that names the address is recorded for one that holds a secret.
export async function readHopRefusal(
  deps: Pick<FetchDeps, 'scanText' | 'settings' | 'wasTyped'>,
  start: AskedAddress,
  hop: Hop,
  context: FetchContext,
): Promise<FetchFault | null> {
  const address = hop.address;
  const from = hop.sentBy === null ? null : pickSafeHost(deps, hop.sentBy);
  const rule = findSecretRule(deps, hop.given, address);

  if (rule !== null) {
    const mayBeExempt = hop.number === 0 || deps.settings.typedAddressCovers === 'redirects';

    const isTyped = await context.read((tx) =>
      start.wasTypedWithLogin === undefined
        ? deps.wasTyped(tx.wired, context.action, start.asked)
        : Promise.resolve(start.wasTypedWithLogin),
    );

    if (!mayBeExempt || !isTyped) {
      return { kind: 'refused', reason: formatSecretReason(from, rule) };
    }
  }

  // The rules let the attempt go to its first address already.
  if (hop.number === 0) {
    return null;
  }

  const ruling = await context.checkDestination(address.href);

  if (ruling.kind === 'allow') {
    return null;
  }

  const host = pickSafeHost(deps, address.host);

  return {
    kind: 'refused',
    host,
    reason:
      ruling.kind === 'ask'
        ? `${from} redirected to ${host}, where nixie has to ask first. To ask, fetch ${host} itself.`
        : `${from} redirected to ${host}, where nixie may not go: ${ruling.reason}`,
  };
}

export function formatSecretReason(from: string | null, rule: string): string {
  return from === null
    ? `the address holds a secret (${rule}), so nixie did not fetch it`
    : `${from} redirected to an address that holds a secret (${rule}), so nixie did not fetch it`;
}

// A host that holds a secret itself would put it in the sentence.
function pickSafeHost(deps: Pick<FetchDeps, 'scanText'>, host: string): string {
  return deps.scanText(host, { shapes: true, isAddress: true }) === null ? host : 'a site';
}
