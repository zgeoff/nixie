import { files } from '@heynixie/files';
import { defineFeature } from '@heynixie/kernel';
import { threads } from '@heynixie/threads';
import type { DrawSandboxes } from './draw/create-draw-sandboxes.ts';
import { SCREENS_MIGRATIONS } from './schema/screens-migrations.ts';
import { changedMessage } from './taps/changed-message.ts';
import { readMatchWords } from './taps/read-match-words.ts';
import { SCREENS_OFFERS } from './taps/screens-offers.ts';
import { tappedMessage } from './taps/tapped-message.ts';
import type { ScreensOptions, ScreensScope, ScreensTables } from './types.ts';
import type { WidgetVersions } from './widgets/create-widget-versions.ts';

export type ScreensKit = ReturnType<typeof defineScreensKit>;

// A kit binds to one running host, so each createScreens() makes its own.
export function defineScreensKit(
  options: Pick<ScreensOptions, 'readDeviceName'>,
  versions: Pick<WidgetVersions, 'migrations'>,
  draw: DrawSandboxes | null,
) {
  return defineFeature<ScreensTables>()({
    name: 'screens',
    subjects: {
      // You remove one. Its session ends it too.
      screen: { shortIDPrefix: 'scn', forget: 'never' },
      layout: { shortIDPrefix: 'lay', forget: 'plain' },

      // A widget goes with its instances, and only while nothing shows them.
      widget: { shortIDPrefix: 'wdg', forget: 'never' },
      instance: { shortIDPrefix: 'wdi', forget: 'never' },
      package: { shortIDPrefix: 'pkg', forget: 'plain' },
    },
    migrations: [...versions.migrations, ...SCREENS_MIGRATIONS],
    uses: {
      files: files.use(),
      messages: threads.messages.use({ tapped: tappedMessage, changed: changedMessage }),
      triggers: threads.triggers.offer<ScreensScope, typeof SCREENS_OFFERS>({
        offers: SCREENS_OFFERS,
        readMatchWords: (tx, asked) => readMatchWords(tx, options, asked),
      }),
      ...(draw === null ? {} : { draw }),
    },
  });
}
