import type { ActionID, ServiceContext, WorkNetwork } from '@heynixie/kernel';
import { listBindings } from '../binding/list-bindings.ts';
import { SecretRefusedError } from '../secret-refused-error.ts';
import type { SecretRef } from '../stored/types.ts';
import type { SecretSource } from '../types.ts';
import type { ClientSource, GrantAsked, OAuthGrant, SecretUse } from '../use/types.ts';
import type { SecretOptions } from './attach-use.ts';
import type { SitesRead } from './own-sites.ts';
import { pickReach } from './pick-reach.ts';
import { pickSites } from './pick-sites.ts';
import { toDefaultSignIn } from './to-default-sign-in.ts';

// What a sealed secret stands for. The options are its feature's, for what the secret has none of
// its own.
export interface SealedFor {
  readonly ref: SecretRef;
  readonly options: SecretOptions;
  readonly scope?: { readonly grantID: string; readonly binding: string };
}

interface KeptParts extends Pick<OAuthGrant, 'noteFailing' | 'readIsShared' | 'slot'> {
  readonly own: SitesRead;

  // the action that signed in, or null when none did
  readonly signedInBy: ActionID | null;

  // what the sign-in names as its client's secret, or null when it names none
  readonly client: ClientSource | null;
  readonly source: SecretSource;
  readonly openNetwork: ServiceContext['openNetwork'];
}

// Where a secret may go, by its own sites or else its feature's, and how its sign-in is renewed.
export function toSecretUse(target: SealedFor, kept: KeptParts): SecretUse {
  const own = kept.own;
  const sites = pickSites(own, target.options);
  const ownSignIn = own.kind === 'own' ? own.signIn : undefined;

  const signIn =
    ownSignIn === undefined ? target.options.signIn : toDefaultSignIn(ownSignIn, kept.client);

  if (sites === null) {
    throw new SecretRefusedError("nixie can't tell where this secret may go, so it goes nowhere");
  }

  const use = { ref: target.ref, source: kept.source, sites };

  if (signIn === undefined) {
    return use;
  }

  const origins = listBindings(sites).flatMap((binding) => binding.origins);
  const coverage = kept.signedInBy === null ? {} : { coveredBy: kept.signedInBy };

  // In the name of the feature that holds the sign-in, which never names the site itself.
  const askNetwork = (asked: GrantAsked): Promise<WorkNetwork> =>
    kept.openNetwork({
      feature: target.ref.slice(0, target.ref.indexOf('/')),
      work: asked.work,
      reaches: [
        pickReach({
          origin: asked.origin,
          sites: { origins },
          within: ownSignIn?.within,
          ...coverage,
        }),
      ],
      runsWhileHeld: asked.runsWhileHeld,
      signal: asked.signal,
    });

  return {
    ...use,
    grant: {
      ...signIn,
      slot: kept.slot,
      readIsShared: kept.readIsShared,
      noteFailing: kept.noteFailing,
      openNetwork: askNetwork,
    },
  };
}
