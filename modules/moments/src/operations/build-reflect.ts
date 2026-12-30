import { done, refuse } from '@heynixie/kernel';
import type { ActionOrigin, ReadTx } from '@heynixie/kernel';
import { findAskingThread } from '@heynixie/threads';
import type { HeldQuery } from '@heynixie/versions';
import { z } from 'zod';
import { CHANGES_MOMENT, MOMENT_TYPE } from '../constants.ts';
import { momentTarget, momentText } from '../inputs/constants.ts';
import { readAsked } from '../reads/read-asker.ts';
import { readChangeableMoment } from '../reads/read-changeable-moment.ts';
import type { Refused } from '../reads/read-changeable-moment.ts';
import type { KeptMoment } from '../state/build-moment-items.ts';
import type { MomentParts, MomentScope } from '../types.ts';
import { describeMomentRefusal, momentRefusal } from './moment-refusal.ts';
import { pickTouchedMoments } from './pick-touched-moments.ts';
import { readShownTitle } from './read-shown-title.ts';
import { writeMomentEdit } from './write-moment-edit.ts';

const reflectInput = z.strictObject({
  ...momentTarget,
  text: momentText.describe(
    'Your reading of the moment, up to 4,000 characters, such as why the decision went the way it did.',
  ),
  reflectionID: z
    .string()
    .exactOptional()
    .describe(
      'The ID that moments_read shows for the reflection to rewrite. Leave it out to add a new one.',
    ),
});

export function buildReflect(parts: MomentParts) {
  return parts.kit.operation({
    description:
      "Adds or rewrites a reflection on a moment, and returns the new version and the reflection's ID. Write your reading of the moment after you read its stretch again with moments_read. nixie labels your writing with your model and the date. Use it on a later turn than the one that kept the moment.",
    input: reflectInput,
    content: ['text'],
    output: z.strictObject({ version: z.int(), reflectionID: z.string() }),
    refusal: momentRefusal,
    describeRefusal: describeMomentRefusal,
    check: async (input, tx) => {
      const asked = await readAsked(tx, parts.options, { actor: tx.action.actor, input });
      const found = await readReflectable(tx, parts, asked, tx.action.cause);

      return found.kind === 'refused' ? found : undefined;
    },
    impact: (input) => ({ ...CHANGES_MOMENT, uses: [{ type: MOMENT_TYPE, id: input.momentID }] }),
    describe: async (input, tx) => {
      const shown = await readShownTitle(tx, parts, input.momentID);

      return {
        sentence:
          input.reflectionID === undefined
            ? `Add a reflection to ${shown.name}`
            : `Rewrite a reflection on ${shown.name}`,
        fields: [{ label: 'Reflection', value: input.text }],
        basis: shown.basis,
      };
    },
    sources: pickTouchedMoments,
    apply: async (tx, input) => {
      const asked = await readAsked(tx, parts.options, { actor: tx.action.actor, input });
      const found = await readReflectable(tx, parts, asked, tx.action.cause);

      if (found.kind === 'refused') {
        return found;
      }

      const body = found.moment.body;

      const written = {
        reflectionID: input.reflectionID ?? tx.newID(),
        ...found.model,
        text: input.text,
        atMs: tx.nowMs,
      };

      const reflections =
        input.reflectionID === undefined
          ? [...body.reflections, written]
          : body.reflections.map((one) =>
              one.reflectionID === input.reflectionID ? written : one,
            );

      const version = await writeMomentEdit(tx, parts, found.moment, { ...body, reflections });

      return done({ version, reflectionID: written.reflectionID });
    },
  });
}

type Reflectable =
  | {
      readonly kind: 'reflectable';
      readonly moment: KeptMoment;

      // The model of the thread that asks.
      readonly model: { readonly provider: string; readonly model: string };
    }
  | Refused;

type ReflectInput = z.infer<typeof reflectInput>;

async function readReflectable(
  tx: ReadTx<MomentScope>,
  parts: MomentParts,
  input: ReflectInput & { readonly asker: HeldQuery },
  cause: ActionOrigin['cause'],
): Promise<Reflectable> {
  const found = await readChangeableMoment(tx, parts, input);

  if (found.kind === 'refused') {
    return found;
  }

  const threadID = findAskingThread(cause);
  const model = threadID === null ? null : await parts.options.readThreadModel(tx.wired, threadID);

  if (model === null) {
    return refuse({ kind: 'no-model' });
  }

  const reflectable = { kind: 'reflectable', moment: found.moment, model } as const;

  if (input.reflectionID === undefined) {
    return reflectable;
  }

  const current = found.moment.body.reflections.find(
    (one) => one.reflectionID === input.reflectionID,
  );

  if (current === undefined) {
    return refuse({ kind: 'no-such-reflection' });
  }

  return current.text === input.text ? refuse({ kind: 'unchanged' }) : reflectable;
}
