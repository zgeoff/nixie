import type { EventEnvelope, Feature, ScrubPayload, Service } from '@heynixie/kernel';
import type { Locks } from '../lock/create-locks.ts';
import type { LockOptions } from '../lock/types.ts';
import type { ScanOptions, SecretMatch } from '../scan/types.ts';
import type { Unsealing } from '../sealed/types.ts';
import type { ServiceScope } from '../sign-in/sign-ins-plan.ts';
import type { FinishSignIn, SignInBrowsers } from '../sign-in/types.ts';
import type { SecretScrub } from '../types.ts';
import type { SECRETS_SERVICE, SecretOptions } from './attach-use.ts';

// One feature's secrets of one type. The prefix starts each of their refs.
export interface Holder {
  readonly prefix: string;
  readonly options: SecretOptions;
}

export interface SecretsOptions {
  // Each secret that the distribution read from a mounted file, such as its root key as text. It may
  // add one while nixie runs, such as a token that was replaced, and never takes one out. Nothing
  // stores them.
  readonly alsoKnown: ReadonlySet<string>;

  // The browsers you sign in with. Left out, nixie refuses to start a feature with a browser sign-in.
  readonly browsers?: SignInBrowsers;

  // Left out, nothing can be locked.
  readonly locks?: LockOptions;
}

// The plan's scrubText and the files service's scrubBytes cut out every secret nixie knows.
export interface SecretsService
  extends
    Service<typeof SECRETS_SERVICE, Feature<ServiceScope, Locks['operations']>>,
    Pick<SecretScrub, 'scrubText' | 'scrubBytes'> {
  // For the network and the browser, which take a sealed secret. No feature gets it.
  readonly unsealing: Unsealing;

  // For the plan's scrubPayload: cuts each secret in alsoKnown out of an event.
  readonly scrubPayload: ScrubPayload;

  // What secret a text holds, or null. Each value nixie knows counts, and with shapes the public
  // shapes of keys too. It names the rule, and never the text that matched.
  readonly scanText: (text: string, options: ScanOptions) => SecretMatch | null;

  // Whether an event's payload holds a secret, or may hold one, for whoever copies the log.
  readonly canHoldSecret: (event: Pick<EventEnvelope, 'clear' | 'kind'>) => boolean;

  // What the page needs to open the locks, or null while there is no key pair. The copies are
  // encrypted.
  readonly readLock: Locks['readLock'];

  // What the page needs for one act that opens a locked secret or changes the lock, or null.
  readonly readLockNeeds: Locks['readLockNeeds'];

  // Holds the key that a tap brought, for the action that the work starts or answers.
  readonly runWithTapKey: Locks['runWithTapKey'];

  // For the devices service, in the write that adds or ends a passkey.
  readonly handlePasskeyAdded: Locks['handlePasskeyAdded'];
  readonly handlePasskeyEnd: Locks['handlePasskeyEnd'];
  readonly readPasskeyNeeds: Locks['readPasskeyNeeds'];

  // For the web server's return page.
  readonly finishSignIn: FinishSignIn;
}
