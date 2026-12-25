import { refuse } from '@heynixie/kernel';
import type { ActionOrigin, ReadTx } from '@heynixie/kernel';
import type { PageAddress } from '../address/parse-page-address.ts';
import type { WebScope } from '../types.ts';
import type { FetchInput } from './fetch-input.ts';
import type { FetchRefusal } from './fetch-refusal.ts';
import { pickPageView } from './pick-page-view.ts';
import { readFetchTarget } from './read-fetch-target.ts';
import { formatSecretReason } from './read-hop-refusal.ts';
import type { FetchDeps } from './types.ts';

interface Refused {
  readonly kind: 'refused';
  readonly refusal: FetchRefusal;
}

type FaultDeps = Pick<FetchDeps, 'readTranscript' | 'scanText' | 'settings' | 'wasTyped'>;

// Why a call can't work, before anybody is asked to approve it: an ID that nixie doesn't know, a part
// that a page doesn't have, or a secret in the address.
export async function readFetchFault(
  deps: FaultDeps,
  tx: ReadTx<WebScope> & { readonly action: Pick<ActionOrigin, 'cause'> },
  input: FetchInput,
): Promise<Refused | undefined> {
  const target = await readFetchTarget(deps, tx, input);

  if (target.kind === 'refused') {
    return target;
  }

  if (target.kind === 'page') {
    const shown = pickPageView(target.page, target.view, false);

    return shown.kind === 'refused' ? shown : undefined;
  }

  const rule = findSecretRule(deps, [target.given, target.rewritten]);

  if (rule === null) {
    return undefined;
  }

  const isTyped = await deps.wasTyped(tx.wired, tx.action, target.asked);

  return isTyped ? undefined : refuse({ kind: 'refused', reason: formatSecretReason(null, rule) });
}

function findSecretRule(
  deps: Pick<FaultDeps, 'scanText'>,
  addresses: readonly (PageAddress | null)[],
): string | null {
  for (const address of addresses) {
    const found =
      address === null ? null : deps.scanText(address.href, { shapes: true, isAddress: true });

    if (found !== null) {
      return found.rule;
    }
  }

  return null;
}
