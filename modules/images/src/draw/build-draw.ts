import { FILE_SUBJECT_TYPE } from '@heynixie/files';
import { refuse } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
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
import { readDrawPlan } from './read-draw-plan.ts';
import { readProfiles } from './read-profiles.ts';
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
  const readOffered = async (tx: ReadTx<ImagesScope>) => {
    const rows = await readProfiles(tx, profiles);

    return rows.some((row) => row.isConnected);
  };

  return {
    description:
      'Draws or edits a picture, saves it and returns its imageID and fileID. A direct call shows you the picture automatically. In a script, use await nixie.scripts.show({ file: result.fileID }). To show it to {{ owner.name }}, send the file with files_send. To edit a saved picture, pass its imageID as fromImageID. Use images_import first for a photo or a picture from code. Editing a photo sends it to the provider. If the provider refuses, choose whether to retry with another listed profile.',
    input: drawInput,
    content: ['prompt'],
    output: drawnImage,
    refusal: drawRefusal,
    describeRefusal: describeDrawRefusal,
    effects: [DRAW, SEND_PHOTO],
    isOffered: readOffered,
    check: async (input, tx) => {
      if (
        input.size !== undefined &&
        (input.aspectRatio !== undefined || input.resolution !== undefined)
      ) {
        return {
          kind: 'invalid',
          path: ['size'],
          message: 'leave size out when choosing an aspect ratio or resolution',
        };
      }

      if (input.fromImageID !== undefined && input.size !== undefined) {
        return {
          kind: 'invalid',
          path: ['size'],
          message: "leave size out with fromImageID, because an edit takes its source's size",
        };
      }

      const plan = await readDrawPlan(tx, profiles, input);

      return plan.kind === 'refused' ? refuse(plan.refusal) : undefined;
    },
    impact: async (input, tx) => {
      const plan = await readDrawPlan(tx, profiles, input);

      const base = { changesData: true, undoable: false, widensAccess: false, uses: [] };

      // It can no longer go, so it names no place, and apply refuses it.
      if (plan.kind === 'refused') {
        return { ...base, destinations: [], price: null };
      }

      return {
        ...base,
        uses: plan.account.uses,
        destinations: [{ kind: 'host', id: plan.provider.host }],
        effects: plan.hasPhoto ? [DRAW, SEND_PHOTO] : [DRAW],
        price: plan.dollars,
      };
    },

    // "Always allow" then holds to the provider, and to the price when it's known, and not to one
    // picture.
    pins: {
      aspectRatio: 'any',
      resolution: 'any',
      size: 'any',
      profile: 'any',
      fromImageID: 'any',
      referenceImageIDs: 'any',
    },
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
          { label: 'Account', value: plan.account.label },
          { label: 'Destination', value: plan.provider.host },
          { label: 'Model', value: plan.model },
          { label: 'Prompt', value: input.prompt },
          {
            label: 'Size',
            value:
              plan.format === undefined
                ? plan.size
                : [plan.format.aspectRatio, plan.format.resolution].filter(Boolean).join(' '),
          },
          ...(plan.source === null ? [] : [toField('Picture to change', plan.source)]),
          ...plan.references.map((row) => toField('Picture to look at', row)),
        ],
        approveLabel: 'Draw',

        // An answer to a card drawn before the profile changed is out of date.
        basis: JSON.stringify([
          plan.account.grantID,
          plan.account.revision,
          plan.provider.id,
          plan.model,
          plan.dollars,
          plan.format,
        ]),
      };
    },
    apply: async (tx, input) => {
      const plan = await readDrawPlan(tx, profiles, input);

      if (plan.kind === 'refused') {
        return refuse(plan.refusal);
      }

      await parts.options.paid.charge(tx.wired, {
        key: tx.action.id,
        dollars: plan.dollars,
        inference: {
          connectionID: plan.account.connectionID,
          provider: plan.provider.id,
          model: plan.model,
          purpose: 'pictures',
          priceBasis: plan.priceBasis,
        },
      });

      return tx.send({
        chargeKey: tx.action.id,
        prompt: input.prompt,
        size: plan.size,
        ...(plan.format === undefined ? {} : { format: plan.format }),
        profile: plan.profile,
        provider: plan.provider.id,
        model: plan.model,
        keyRef: plan.account.grantID,
        source:
          plan.source === null
            ? null
            : {
                ...toSent(plan.source),
                needsPadding: plan.format === undefined && !isImageSize(plan.source.size),
              },
        references: plan.references.map((row) => toSent(row)),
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
