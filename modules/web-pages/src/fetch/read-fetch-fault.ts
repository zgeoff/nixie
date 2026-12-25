import { refuse } from '@heynixie/kernel';
import type { ActionOrigin, ReadTx } from '@heynixie/kernel';
import type { WebScope } from '../types.ts';
import type { FetchInput } from './fetch-input.ts';
import type { FetchRefusal } from './fetch-refusal.ts';
import { findSecretRule } from './find-secret-rule.ts';
import { pickPageView } from './pick-page-view.ts';
import { readFetchTarget } from './read-fetch-target.ts';
import type { AddressTarget } from './read-fetch-target.ts';
import { formatSecretReason } from './read-hop-refusal.ts';
import type { FetchDeps } from './types.ts';

interface Refused {
  readonly kind: 'refused';
  readonly refusal: FetchRefusal;
}

type FaultDeps = Pick<FetchDeps, 'readTranscript' | 'scanText' | 'settings' | 'wasTyped'>;

type FaultTx = ReadTx<WebScope> & { readonly action: Pick<ActionOrigin, 'cause'> };

// Why a call can't work, before anybody is asked to approve it: an ID that nixie doesn't know, a part
// that a page doesn't have, or a secret in the address.
export async function readFetchFault(
  deps: FaultDeps,
  tx: FaultTx,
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

  return readAddressFault(deps, tx, target);
}

// Why nixie doesn't open the address that a call names: a secret in it, its login included, that the
// user didn't type.
export async function readAddressFault(
  deps: Pick<FetchDeps, 'scanText' | 'wasTyped'>,
  tx: FaultTx,
  target: AddressTarget,
): Promise<Refused | undefined> {
  const rewritten = target.rewritten;

  const rule =
    findSecretRule(deps, target.asked, target.given) ??
    (rewritten === null ? null : findSecretRule(deps, rewritten.href, rewritten));

  if (rule === null) {
    return undefined;
  }

  const isTyped = await deps.wasTyped(tx.wired, tx.action, target.asked);

  return isTyped ? undefined : refuse({ kind: 'refused', reason: formatSecretReason(null, rule) });
}
