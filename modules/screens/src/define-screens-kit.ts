import { files } from '@heynixie/files';
import { defineFeature } from '@heynixie/kernel';
import { threads } from '@heynixie/threads';
import type { DrawSandboxes } from './draw/create-draw-sandboxes.ts';
import { SCREENS_MIGRATIONS } from './schema/screens-migrations.ts';
import { changedMessage } from './taps/changed-message.ts';
import { SCREENS_OFFERS } from './taps/screens-offers.ts';
import { tappedMessage } from './taps/tapped-message.ts';
import type { ScreensScope, ScreensTables } from './types.ts';
import type { WidgetVersions } from './widgets/create-widget-versions.ts';

export type ScreensKit = ReturnType<typeof defineScreensKit>;

// A kit binds to one running host, so each createScreens() makes its own.
export function defineScreensKit(
  versions: Pick<WidgetVersions, 'migrations'>,
  draw: DrawSandboxes | null,
) {
  return defineFeature<ScreensTables>()({
    name: 'screens',
    subjects: {
      // You remove one. Its session ends it too.
      screen: { shortIDPrefix: 'scn', neverForgotten: true },
      layout: { shortIDPrefix: 'lay' },
      widget: { shortIDPrefix: 'wdg' },
      instance: { shortIDPrefix: 'wdi' },
      package: { shortIDPrefix: 'pkg' },
    },
    migrations: [...versions.migrations, ...SCREENS_MIGRATIONS],
    uses: {
      files: files.use(),
      messages: threads.messages.use({ tapped: tappedMessage, changed: changedMessage }),
      triggers: threads.triggers.offer<ScreensScope, typeof SCREENS_OFFERS>({
        offers: SCREENS_OFFERS,
      }),
      ...(draw === null ? {} : { draw }),
    },
  });
}
