import type { DevicesOptions, SessionKind } from '@heynixie/devices';
import { APP_KIND, READER_KIND, SCREEN_KIND } from './constants.ts';
import type { Actors } from './types.ts';

// Who can sign in, or hold a token of the settings, and the actor each acts as. The first is your own
// browser, which a sign-in code gives.
export function listSessionKinds(
  actors: Pick<Actors, 'owner' | 'reader' | 'screen'>,
  hasReaderTokens: boolean,
): DevicesOptions['sessionKinds'] {
  const app: SessionKind = { name: APP_KIND, actor: actors.owner, hasFeed: true };

  // Nobody touches a screen on a wall, so its open connection keeps it signed in.
  const screen: SessionKind = { name: SCREEN_KIND, actor: actors.screen, staysWhileOpen: true };

  // Without a token no kind is a reader, so no sign-in code can name one.
  return hasReaderTokens
    ? [app, screen, { name: READER_KIND, actor: actors.reader }]
    : [app, screen];
}
