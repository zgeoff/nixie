import { FILE_SUBJECT_TYPE } from '@heynixie/files';
import { refuse } from '@heynixie/kernel';
import type { Impact, Operation } from '@heynixie/kernel';
import type { z } from 'zod';
import { DRAW_TIMES } from '../constants.ts';
import { drawnImage } from '../operations/constants.ts';
import { isImageSize } from '../pictures/is-image-size.ts';
import type { ImageRow, ImagesParts, ImagesScope } from '../types.ts';
import { drawInput, drawRefusal } from './constants.ts';
import type { DrawInput, DrawRefusal } from './constants.ts';
import { describeDrawRefusal } from './describe-draw-refusal.ts';
import { drawIntent } from './draw-intent.ts';
import type { DrawIntent } from './draw-intent.ts';
import { makeReadHasConnection } from './make-read-has-connection.ts';
import { readDrawPlan } from './read-draw-plan.ts';
import type { ProfileDeps } from './read-profiles.ts';
import { runDrawAttempt } from './run-draw-attempt.ts';
import type { SentDraw } from './run-draw-attempt.ts';
import { writeDrawEnd } from './write-draw-end.ts';

const DRAW = 'images.draw';
const SEND_PHOTO = 'images.send-photo';

// The one operation that leaves nixie. A draw from a photo of the user's is a send of its own kind, so
// a rule that lets nixie draw never lets a photo go.
export function buildDraw(
  parts: ImagesParts,
  profiles: ProfileDeps,
): Operation<
  ImagesScope,
  DrawInput,
  z.infer<typeof drawnImage>,
  DrawRefusal,
  undefined,
  DrawIntent,
  SentDraw
> {
  const paid = parts.options.paid;

  return {
    description:
      "Draws a new picture or changes one of the library, keeps it, and returns its ID. You see the picture at once, and {{ owner.name }} sees it in the chat only when you send its file with files_send. Use it when {{ owner.name }} asks for a picture or a change to one. To change a picture, name it in fromImageID, because each change starts from the kept picture and never from your memory of it. To bring in a photo or a code run's picture first, use images_import. When a provider refuses, the result lists the profiles, and you decide whether to try another.",
    input: drawInput,
    content: ['prompt'],
    output: drawnImage,
    refusal: drawRefusal,
    describeRefusal: describeDrawRefusal,
    effects: [DRAW, SEND_PHOTO],
    isOffered: makeReadHasConnection(parts.options.providers),
    check: async (input, tx) => {
      if (input.fromImageID !== undefined && input.size !== undefined) {
        return {
          kind: 'invalid',
          path: ['size'],
          message: "leave size out with fromImageID, because an edit takes its source's size",
        };
      }

      const plan = await readDrawPlan(tx, profiles, input);

      if (plan.kind === 'refused') {
        return refuse(plan.refusal);
      }

      const room = await paid.readRoom(tx.wired, plan.dollars);

      return room.kind === 'room' ? undefined : refuse(room);
    },
    impact: async (input, tx): Promise<Impact> => {
      const plan = await readDrawPlan(tx, profiles, input);

      const base = { changesData: true, undoable: false, widensAccess: false };

      // It can no longer go, so it names no place, and apply refuses it.
      if (plan.kind === 'refused') {
        return { ...base, destinations: [], price: null };
      }

      return {
        ...base,
        destinations: [{ kind: 'host', id: plan.provider.host }],
        effects: plan.hasPhoto ? [DRAW, SEND_PHOTO] : [DRAW],
        price: plan.dollars,
      };
    },

    // "Always allow" then holds to the provider and the price, and not to one picture.
    pins: { size: 'any', profile: 'any', fromImageID: 'any', referenceImageIDs: 'any' },
    describe: async (input, tx) => {
      const plan = await readDrawPlan(tx, profiles, input);

      if (plan.kind === 'refused') {
        return {
          sentence: 'Draw a picture',
          fields: [{ label: 'Prompt', value: input.prompt }],
          basis: 'refused',
        };
      }

      return {
        sentence:
          plan.source === null
            ? `Draw a picture with ${plan.provider.name}`
            : `Change a picture with ${plan.provider.name}`,
        fields: [
          { label: 'Provider', value: plan.provider.name },
          { label: 'Prompt', value: input.prompt },
          { label: 'Size', value: plan.size },
          ...(plan.source === null ? [] : [toField('Picture to change', plan.source)]),
          ...plan.references.map((row) => toField('Picture to look at', row)),
        ],
        approveLabel: 'Draw',

        // An answer to a card drawn before the profile changed is out of date.
        basis: JSON.stringify([plan.provider.id, plan.model, plan.dollars]),
      };
    },
    apply: async (tx, input) => {
      const plan = await readDrawPlan(tx, profiles, input);

      if (plan.kind === 'refused') {
        return refuse(plan.refusal);
      }

      const room = await paid.charge(tx.wired, { key: tx.action.id, dollars: plan.dollars });

      if (room.kind === 'no-room') {
        return refuse(room);
      }

      return tx.send({
        chargeKey: tx.action.id,
        prompt: input.prompt,
        size: plan.size,
        profile: plan.profile,
        provider: plan.provider.id,
        model: plan.model,
        keyRef: plan.keyRef,
        source:
          plan.source === null
            ? null
            : { ...toSent(plan.source), needsPadding: !isImageSize(plan.source.size) },
        references: plan.references.map((row) => toSent(row)),
        hasPhoto: plan.hasPhoto,
      });
    },
    send: {
      intent: drawIntent,

      // Nobody can tell whether a draw with no answer cost money, so nothing repeats it.
      retry: { kind: 'never' },
      whenUnknown: 'fail',
      timeLimitMs: DRAW_TIMES.timeLimitMs,
      waitMs: DRAW_TIMES.waitMs,
      attempt: (intent, context) => runDrawAttempt(parts, intent, context),
      record: (tx, intent, outcome) => writeDrawEnd(tx, { parts, profiles }, intent, outcome),
    },
  };
}

function toField(label: string, row: ImageRow) {
  return { label, file: { type: FILE_SUBJECT_TYPE, id: row.file_id } };
}

function toSent(row: ImageRow) {
  return { imageID: row.image_id, fileID: row.file_id };
}
