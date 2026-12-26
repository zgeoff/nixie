import { done, field, refuse } from '@heynixie/kernel';
import { z } from 'zod';
import { LAYOUT_TYPE, READ_IMPACT, SCREEN_TYPE } from '../constants.ts';
import type { ScreensKit } from '../define-screens-kit.ts';
import { refusals, screenIDField } from '../operations/constants.ts';
import { describeScreensRefusal } from '../operations/describe-screens-refusal.ts';
import { readScreen } from '../operations/read-screen.ts';
import type { ScreensParts } from '../types.ts';
import { readSavedLayouts } from './read-saved-layouts.ts';

const savedLayout = z.object({
  layoutID: field.id(LAYOUT_TYPE),
  name: field.modelText(),
  savedAt: field.time(),
});

const output = z.array(savedLayout);
const inputSchema = z.strictObject({ screenID: screenIDField });

export function buildListLayouts(kit: ScreensKit, parts: ScreensParts) {
  return kit.operation({
    description:
      'Returns the layouts saved for one screen, each with its name and the time it was saved. Use it to find the layoutID for screens_restore_layout or screens_remove_layout. It leaves out the layout that the screen holds now, which screens_list shows.',
    input: inputSchema,
    output,
    refusal: refusals.noScreen,
    describeRefusal: describeScreensRefusal,
    impact: (given) => ({ ...READ_IMPACT, uses: [{ type: SCREEN_TYPE, id: given.screenID }] }),
    describe: () => ({ sentence: 'List the saved layouts of a screen', fields: [] }),
    apply: async (tx, given) => {
      const found = await readScreen(tx, parts, given.screenID, {});

      if (found.kind === 'refused') {
        return refuse({ kind: 'no-screen' });
      }

      const saved = await readSavedLayouts(tx, found.row.screen_id);

      return done(
        output.parse(
          saved.map((layout) => ({
            layoutID: layout.layoutID,
            name: layout.name,
            savedAt: layout.savedAtMs,
          })),
        ),
      );
    },
  });
}
