import type { Log } from '@heynixie/log/records';
import type { Logger } from '@heynixie/logger';
import type { SecretFinder } from '@heynixie/secret-scan';
import type { IsOwnerTyped } from '../page/secret-scan';
import type { SecretGuard } from '../utils/secret-guard';
import type { WebFetchConfig } from '../web/web-fetch-defaults';
import type { CaptchaSolver } from './captcha-solver';
import type { Computer } from './start-computer';

export interface ComputerToolOptions {
  readonly computer: Computer;

  // answers a widget a page shows, such as a reCAPTCHA, in place of a person. Without one, a
  // tab that shows a challenge reaches the assistant, which hands the computer to the user
  readonly solver?: CaptchaSolver;

  // the log whose writer holds the stored pages and the files an export leaves
  readonly log: Pick<Log, 'writer'>;

  // the scan that refuses a URL that holds a secret
  readonly findSecret: SecretFinder;

  // the scan of browser traffic for known server values
  readonly findOwnSecret: SecretFinder;
  readonly isOwnerTyped: IsOwnerTyped;
  readonly logger: Logger;

  // the ranges the deployment lists as internal
  readonly deniedRanges: readonly string[];
  readonly fetch: Pick<
    WebFetchConfig,
    'limits' | 'linkPathChars' | 'pageStoreBytes' | 'imageLongEdge' | 'secretTypedURLCovers'
  >;

  // keeps a stored secret out of a result and out of a URL; read at each use, because the feature
  // that binds it starts after the computer. Without it, nothing is kept out.
  readonly readGuard?: () => SecretGuard;

  // starts the finder of one call, which finds the short ID of the place that the call's snapshot
  // blocks and that covers a URL, for a capture that shows another page than its decision saw
  readonly makeBlockedPlaceFinder?: (
    callSequence: number,
  ) => (url: string) => Promise<string | null>;
}
