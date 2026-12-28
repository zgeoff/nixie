import { files } from '@heynixie/files';
import { defineFeature } from '@heynixie/kernel';
import { threads } from '@heynixie/threads';
import { PACKAGE_TYPE, SCREEN_TYPE, WIDGET_TYPE } from './constants.ts';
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
  const kit = defineFeature<ScreensTables>()({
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
      files: files.use((wired, item, fileID): Promise<boolean> =>
        item.type === WIDGET_TYPE
          ? readWidgetFile(wired, item.id, fileID)
          : Promise.resolve(item.type === SCREEN_TYPE || item.type === PACKAGE_TYPE),
      ),
      messages: threads.messages.use({ tapped: tappedMessage, changed: changedMessage }),
      triggers: threads.triggers.offer<ScreensScope, typeof SCREENS_OFFERS>({
        offers: SCREENS_OFFERS,
        readMatchWords: (tx, asked) => readMatchWords(tx, options, asked),
      }),
      ...(draw === null ? {} : { draw }),
    },
  });

  // Old screen previews named the first widget or image they drew. Only a
  // widget revision can establish that the widget owns one of those files.
  const readWidgetFile = kit.readPort(async (tx, widgetID: string, fileID: string) => {
    const complete = await tx.readIsWhole(['widgets']);

    if (!complete) {
      throw new Error(
        'nixie could not check older widget files. Restart nixie to rebuild the widget list and try again.',
      );
    }

    const file = await tx.db
      .selectFrom('screens_widget_files')
      .select('file_id')
      .where('widget_id', '=', widgetID)
      .where('file_id', '=', fileID)
      .executeTakeFirst();

    return file !== undefined;
  });

  return kit;
}
