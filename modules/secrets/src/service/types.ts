import type { EventEnvelope, ScrubPayload, SealedSecret, Service } from '@heynixie/kernel';
import type { ScanOptions, SecretMatch } from '../scan/types.ts';
import type { Unsealing } from '../sealed/types.ts';
import type { FinishSignIn, SignInBrowsers } from '../sign-in/types.ts';
import type { SecretScrub } from '../types.ts';
import type { SECRETS_SERVICE } from './attach-use.ts';
import type { MountedSecret } from './build-mounted-use.ts';

export interface SecretsOptions {
  // Each secret that the distribution read from a mounted file, such as its root key as text. It may
  // add one while nixie runs, such as a token that was replaced, and never takes one out. Nothing
  // stores them.
  readonly alsoKnown: ReadonlySet<string>;

  // The browsers you sign in with. Left out, nixie refuses to start a feature with a browser sign-in.
  readonly browsers?: SignInBrowsers;
}

// The plan's scrubText and the files service's scrubBytes cut out every secret nixie knows.
export interface SecretsService
  extends Service<typeof SECRETS_SERVICE>, Pick<SecretScrub, 'scrubText' | 'scrubBytes'> {
  // For the network and the browser, which take a sealed secret. No feature gets it.
  readonly unsealing: Unsealing;

  // Seals a secret that the distribution reads from a mounted file. It goes to its sites alone, and
  // nothing stores it.
  readonly sealMounted: (mounted: MountedSecret) => SealedSecret;

  // For the plan's scrubPayload: cuts each secret in alsoKnown out of an event.
  readonly scrubPayload: ScrubPayload;

  // What secret a text holds, or null. Each value nixie knows counts, and with shapes the public
  // shapes of keys too. It names the rule, and never the text that matched.
  readonly scanText: (text: string, options: ScanOptions) => SecretMatch | null;

  // Whether an event's payload holds a secret, or may hold one, for whoever copies the log.
  readonly canHoldSecret: (event: Pick<EventEnvelope, 'clear' | 'kind'>) => boolean;

  // For the web server's return page.
  readonly finishSignIn: FinishSignIn;
}
