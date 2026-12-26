import { done, refuse } from '@heynixie/kernel';
import { z } from 'zod';
import { CHANGE_IMPACT, SCREEN_TYPE } from '../constants.ts';
import type { ScreensKit } from '../define-screens-kit.ts';
import { readSavedLayouts } from '../layout/read-saved-layouts.ts';
import { readScreenRow } from '../state/read-screen-row.ts';
import type { ScreensParts, ScreensRead } from '../types.ts';
import { refusals, screenIDField } from './constants.ts';
import { describeScreensRefusal } from './describe-screens-refusal.ts';
import { readScreenName } from './read-screen-name.ts';
import { writeRemoved } from './write-removed.ts';

const input = z.strictObject({ screenID: screenIDField });
const outputSchema = z.null();
const refusalSchema = z.discriminatedUnion('kind', [refusals.noScreen, refusals.signedIn]);

export function buildRemove(kit: ScreensKit, parts: ScreensParts) {
  const readStep = async (tx: ScreensRead, given: z.infer<typeof input>) => {
    const row = await readScreenRow(tx, given);

    if (row === null) {
      return refuse({ kind: 'no-screen' });
    }

    const isSignedIn = await parts.options.isSessionLive(tx.wired, row.session_id);

    return isSignedIn ? refuse({ kind: 'signed-in' }) : ({ kind: 'ready', row } as const);
  };

  return kit.operation({
    description:
      'Takes a screen whose sign-in has ended off the list, with its saved layouts. The widgets stay. Sign out a screen that is still signed in instead.',
    input,
    output: outputSchema,
    refusal: refusalSchema,
    describeRefusal: describeScreensRefusal,
    check: async (given, tx) => {
      const step = await readStep(tx, given);

      return step.kind === 'refused' ? step : undefined;
    },
    impact: (given) => ({ ...CHANGE_IMPACT, uses: [{ type: SCREEN_TYPE, id: given.screenID }] }),
    describe: async (given, tx) => {
      const row = await readScreenRow(tx, given);
      const layouts = await readSavedLayouts(tx, given.screenID);

      const name =
        row === null ? 'a screen' : await readScreenName(tx, parts.options, row.session_id);

      return {
        sentence: `Remove ${name}`,
        fields: layouts.map((layout) => ({ label: 'Deletes the layout', value: layout.name })),
        approveLabel: 'Remove',
      };
    },
    apply: async (tx, given) => {
      const step = await readStep(tx, given);

      if (step.kind === 'refused') {
        return step;
      }

      await writeRemoved(tx, parts, step.row.screen_id);

      return done(null);
    },
  });
}
