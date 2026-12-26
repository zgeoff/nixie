import { done, refuse } from '@heynixie/kernel';
import { z } from 'zod';
import { CHANGE_IMPACT, LAYOUT_KINDS, LAYOUT_TYPE } from '../constants.ts';
import type { ScreensKit } from '../define-screens-kit.ts';
import { layoutIDField, refusals } from '../operations/constants.ts';
import { describeScreensRefusal } from '../operations/describe-screens-refusal.ts';
import type { ScreensRead } from '../types.ts';
import { readSavedLayouts } from './read-saved-layouts.ts';
import type { SavedLayout } from './read-saved-layouts.ts';

const inputSchema = z.strictObject({ layoutID: layoutIDField });
const outputSchema = z.null();

export function buildRemoveLayout(kit: ScreensKit) {
  return kit.operation({
    description:
      'Deletes a saved layout. The widgets in it stay, and so does what the screen shows now.',
    input: inputSchema,
    output: outputSchema,
    refusal: refusals.missing,
    describeRefusal: describeScreensRefusal,
    check: async (given, tx) => {
      const layout = await readLayout(tx, given.layoutID);

      return layout === null ? refuse({ kind: 'missing' }) : undefined;
    },
    impact: (given) => ({ ...CHANGE_IMPACT, uses: [{ type: LAYOUT_TYPE, id: given.layoutID }] }),
    describe: async (given, tx) => {
      const layout = await readLayout(tx, given.layoutID);

      return {
        sentence: 'Delete a saved layout',
        fields: [{ label: 'Layout', value: layout?.name ?? '' }],
        approveLabel: 'Delete',
      };
    },
    apply: async (tx, given) => {
      const layout = await readLayout(tx, given.layoutID);

      if (layout === null) {
        return refuse({ kind: 'missing' });
      }

      await tx.append({
        kind: LAYOUT_KINDS.removed,
        subject: { type: LAYOUT_TYPE, id: layout.layoutID },
      });

      return done(null);
    },
  });
}

async function readLayout(tx: ScreensRead, layoutID: string): Promise<SavedLayout | null> {
  const layouts = await readSavedLayouts(tx);

  return layouts.find((one) => one.layoutID === layoutID) ?? null;
}
