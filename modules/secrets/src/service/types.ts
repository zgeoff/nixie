import type { EventEnvelope, Feature, ScrubPayload, Service, WiredPort } from '@heynixie/kernel';
import type { createSealedReads } from '../key-holder/create-sealed-reads.ts';
import type { KeyHolder } from '../key-holder/types.ts';
import type { ScanOptions, SecretMatch } from '../scan/types.ts';
import type { Unsealing } from '../sealed/types.ts';
import type { ServiceScope } from '../sign-in/sign-ins-plan.ts';
import type { FinishSignIn, SignInBrowsers } from '../sign-in/types.ts';
import type { SecretScrub, Sites } from '../types.ts';
import type { SECRETS_SERVICE, SecretOptions } from './attach-use.ts';

// One feature's secrets of one type. The prefix starts each of their refs.
export interface Holder {
  readonly prefix: string;
  readonly holderOf?: (ref: string) => string;
  readonly options: SecretOptions;
}

export interface SecretsOptions {
  // Each secret that the distribution read from a mounted file, such as its root key as text. It may
  // add one while nixie runs, such as a token that was replaced, and never takes one out. Nothing
  // stores them.
  readonly alsoKnown: ReadonlySet<string>;

  // The browsers you sign in with. Left out, nixie refuses to start a feature with a browser sign-in.
  readonly browsers?: SignInBrowsers;

  // Whom secrets asks to open a sealed value. Left out, no secret can be sealed.
  readonly keyHolder?: KeyHolder;
}

// The plan's scrubText and the files service's scrubBytes cut out every secret nixie knows.
export interface SecretsService
  extends
    Service<
      typeof SECRETS_SERVICE,
      Feature<ServiceScope, ReturnType<typeof createSealedReads>['operations']>
    >,
    Pick<SecretScrub, 'scrubText' | 'scrubBytes'> {
  // For the network and the browser, which take a sealed secret. No feature gets it.
  readonly unsealing: Unsealing;

  // Only the distribution can move a former holder's individual pasted key during upgrade.
  readonly transfer: WiredPort<
    [move: { ref: string; from: string; to: string }],
    { readonly sites: Sites | null } | null
  >;

  // For the plan's scrubPayload: cuts each secret in alsoKnown out of an event.
  readonly scrubPayload: ScrubPayload;

  // Which rule matched a value nixie keeps, or null. The match omits the text that held it.
  readonly scanText: (text: string, options: ScanOptions) => SecretMatch | null;

  // Whether an event's payload holds a secret, or may hold one, for whoever copies the log.
  readonly canHoldSecret: (event: Pick<EventEnvelope, 'clear' | 'kind'>) => boolean;

  // For the web server's return page.
  readonly finishSignIn: FinishSignIn;
}
