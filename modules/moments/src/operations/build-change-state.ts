import { done, refuse } from '@heynixie/kernel';
import type { ReadTx } from '@heynixie/kernel';
import type { HeldQuery } from '@heynixie/versions';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { CHANGES_MOMENT, MOMENT_TYPE } from '../constants.ts';
import { momentTarget } from '../inputs/constants.ts';
import { readAsked } from '../reads/read-asker.ts';
import { readChangeableMoment } from '../reads/read-changeable-moment.ts';
import type { MomentLookup } from '../reads/read-changeable-moment.ts';
import type { MomentParts, MomentScope } from '../types.ts';
import { describeMomentRefusal, momentRefusal } from './moment-refusal.ts';
import { readShownTitle } from './read-shown-title.ts';
import { versionOutput } from './version-output.ts';

const stateInput = z.strictObject(momentTarget);

type StateInput = z.infer<typeof stateInput>;

const CHANGES = {
  retire: {
    description:
      'Retires a moment that no longer matters, so moments_find leaves it out. Use it for a moment whose decision no longer holds. It keeps its stretch and its words, and moments_read still opens it. To bring one back, use moments_restore.',
    from: 'active',
    refusal: 'already-retired',
    verb: 'Retire',
  },
  restore: {
    description:
      'Brings a retired moment back, so moments_find lists it again. Find a retired one with includeRetired in moments_find.',
    from: 'retired',
    refusal: 'not-retired',
    verb: 'Restore',
  },
} as const;

// A retirement and a restoration keep the version, so an edit made from what was read before one
// still goes through.
export function buildChangeState(parts: MomentParts, change: keyof typeof CHANGES) {
  const facts = CHANGES[change];

  const readMovable = async (
    tx: ReadTx<MomentScope>,
    input: StateInput & { readonly asker: HeldQuery },
  ): Promise<MomentLookup> => {
    const found = await readChangeableMoment(tx, parts, input);

    return found.kind === 'found' && found.moment.state !== facts.from
      ? refuse({ kind: facts.refusal })
      : found;
  };

  return parts.kit.operation({
    description: facts.description,
    input: stateInput,
    output: versionOutput,
    refusal: momentRefusal,
    describeRefusal: describeMomentRefusal,
    check: async (input, tx) => {
      const asked = await readAsked(tx, parts.options, { actor: tx.action.actor, input });
      const found = await readMovable(tx, asked);

      return found.kind === 'refused' ? found : undefined;
    },
    impact: (input) => ({ ...CHANGES_MOMENT, uses: [{ type: MOMENT_TYPE, id: input.momentID }] }),
    describe: async (input, tx) => {
      const shown = await readShownTitle(tx, parts, input.momentID);

      return {
        sentence: `${facts.verb} ${shown.name}`,
        fields: [],
        approveLabel: facts.verb,
        basis: shown.basis,
      };
    },
    sources: () => [],
    apply: async (tx, input) => {
      const asked = await readAsked(tx, parts.options, { actor: tx.action.actor, input });
      const found = await readMovable(tx, asked);

      if (found.kind === 'refused') {
        return found;
      }

      const moment = found.moment;

      const moved = await parts.items[change](tx, moment.item, moment.version);

      invariant(moved.kind === 'applied', `the ${change} of a moment ended ${moved.kind}`);

      await tx.withdrawQuestions({ type: MOMENT_TYPE, id: moment.item.id });

      return done({ version: moved.item.version });
    },
  });
}
