import type {
  ActionID,
  FeatureKit,
  SealedSecret,
  ServiceContext,
  WiredReadPort,
  WiredTx,
} from '@heynixie/kernel';
import type { KeptSignIn } from '../service/attach-use.ts';
import type { ServiceTables } from '../service/sites-projection.ts';
import type { Binding, SecretScrub } from '../types.ts';
import type { ClientRead } from '../use/types.ts';
import type { BeginTx, KeptGrants, SignInBrowsers, SignInHooks } from './types.ts';

export interface ServiceScope {
  readonly name: 'secrets';
  readonly tables: ServiceTables;
  readonly subjects: 'secrets.secret' | 'secrets.sign-in';
}

interface TokenToKeep {
  readonly value: string;
  readonly label: string;
  readonly sites: Binding;
  readonly signIn: KeptSignIn;
  readonly actionID: ActionID;
  readonly replaces: string | undefined;
  readonly old: 'dropped' | 'forgotten';
}

export interface SignInsPlan {
  readonly kit: Pick<FeatureKit<ServiceScope>, 'port' | 'readPort' | 'worker'>;
  readonly scrub: SecretScrub;

  // null in a distribution that no browser signs in to
  readonly browsers: SignInBrowsers | null;
  readonly getContext: () => ServiceContext;
  readonly findHooks: (holder: string) => SignInHooks | undefined;

  // The kept secret that a sealed one of the feature stands for, or null for any other.
  readonly findClientRef: (holder: string, secret: SealedSecret) => string | null;
  readonly readClient: WiredReadPort<[ref: string], ClientRead>;
  readonly readGrants: WiredReadPort<[], KeptGrants>;

  // Whether a new token may take the ref with these sites and this sign-in. It throws when not.
  readonly checkReplace: (
    tx: BeginTx,
    holder: string,
    ref: string,
    next: Pick<TokenToKeep, 'signIn' | 'sites'>,
  ) => Promise<void>;
  readonly keep: (wired: WiredTx, holder: string, token: TokenToKeep) => Promise<string>;

  // Ends once no removal is being told to a provider, or after the time it has for that.
  readonly waitForRemovals: (isUnderWay: () => Promise<boolean>) => Promise<void>;
}
