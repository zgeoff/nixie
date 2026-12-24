import { done, refuse } from '@heynixie/kernel';
import type { ReadTx } from '@heynixie/kernel';
import { findAskingThread } from '@heynixie/threads';
import { z } from 'zod';
import { CHANGES_MOMENT, MOMENT_TYPE } from '../constants.ts';
import { momentTarget, momentText } from '../inputs/constants.ts';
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
      'A reflection of yours to rewrite, by the ID that moments_read shows. Leave it out to add a new one.',
    ),
});

export function buildReflect(parts: MomentParts) {
  return parts.kit.operation({
    description:
      "Adds your reflection to a moment, and returns the new version and the reflection's ID. A reflection is your reading of the moment, written after you read its stretch again with moments_read. nixie labels it with your model and the date. Use it on a later turn than the one that kept the moment. You can rewrite only a reflection that your own model wrote, so add yours beside another model's.",
    input: reflectInput,
    content: ['text'],
    output: z.strictObject({ version: z.int(), reflectionID: z.string() }),
    refusal: momentRefusal,
    describeRefusal: describeMomentRefusal,
    check: async (input, tx) => {
      const found = await readReflectable(tx, parts, input, {
        threadID: findAskingThread(tx.action.cause),
        seq: null,
      });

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
      const found = await readReflectable(tx, parts, input, {
        threadID: findAskingThread(tx.action.cause),
        seq: tx.action.startedSeq,
      });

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

interface Asked {
  // The thread that asks, or null when none does.
  readonly threadID: string | null;

  // Where the action began, so an approval later still names the model that asked. null while it is
  // asked.
  readonly seq: number | null;
}

async function readReflectable(
  tx: ReadTx<MomentScope>,
  parts: MomentParts,
  input: ReflectInput,
  asked: Asked,
): Promise<Reflectable> {
  const found = await readChangeableMoment(tx, parts, input);

  if (found.kind === 'refused') {
    return found;
  }

  const model =
    asked.threadID === null
      ? null
      : await parts.options.readThreadModel(tx.wired, asked.threadID, asked.seq);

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

  if (current.provider !== model.provider || current.model !== model.model) {
    return refuse({ kind: 'not-your-reflection' });
  }

  return current.text === input.text ? refuse({ kind: 'unchanged' }) : reflectable;
}
