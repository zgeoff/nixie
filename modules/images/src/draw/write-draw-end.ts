import { done, refuse } from '@heynixie/kernel';
import type { WriteTx } from '@heynixie/kernel';
import type { z } from 'zod';
import { IMAGE_KINDS, IMAGE_SUBJECT_TYPE } from '../constants.ts';
import type { drawnImage } from '../operations/constants.ts';
import { toImageID } from '../state/to-image-id.ts';
import type { ImagesParts, ImagesScope } from '../types.ts';
import { alternatives } from './constants.ts';
import type { DrawRefusal } from './constants.ts';
import type { DrawIntent } from './draw-intent.ts';
import { readProfiles } from './read-profiles.ts';
import type { ProfileDeps } from './read-profiles.ts';
import type { SentDraw } from './run-draw-attempt.ts';

type DrawOutcome =
  | { readonly kind: 'done'; readonly sent: SentDraw | null }
  | { readonly kind: 'failed' | 'abandoned'; readonly mayHaveGone?: true };

interface DrawEndDeps {
  readonly parts: ImagesParts;
  readonly profiles: ProfileDeps;
}

type DrawEnd =
  | { readonly kind: 'done'; readonly value: z.infer<typeof drawnImage> }
  | { readonly kind: 'refused'; readonly refusal: DrawRefusal };

// Settles the charge, and keeps the picture or says why there is none.
export async function writeDrawEnd(
  tx: WriteTx<ImagesScope>,
  deps: DrawEndDeps,
  intent: DrawIntent,
  outcome: DrawOutcome,
): Promise<DrawEnd | undefined> {
  const sent = outcome.kind === 'done' ? outcome.sent : null;

  await deps.parts.options.paid.settle(
    tx.wired,
    intent.chargeKey,
    canBeBilled(outcome),
    sent?.reportedDollars,
  );

  // The user forgot the request while the draw was out, so nixie keeps no picture of it.
  const isForgotten = await tx.readIsErased({ type: 'kernel.action', id: intent.chargeKey });

  if (sent === null || isForgotten) {
    return undefined;
  }

  if (sent.kind !== 'drawn') {
    const listed = await readProfiles(tx, deps.profiles);

    return refuse({
      kind: sent.kind === 'refused' ? 'provider-refused' : 'failed',
      said: sent.message,
      profiles: alternatives.parse(listed),
    });
  }

  const image = tx.newSubject(IMAGE_SUBJECT_TYPE);

  await deps.parts.files.save(tx.wired, sent, {
    copies: [image],
    isShared: true,
    isListed: false,
  });

  await tx.append({
    kind: IMAGE_KINDS.drawn,
    subject: image,
    clear: {
      file: sent.staged,
      from: intent.source?.imageID ?? null,
      references: intent.references.map((reference) => reference.imageID),
      profile: intent.profile,
      model: intent.model,
      size: sent.size,
    },
    copies: [],
    payload: { prompt: intent.prompt },
  });

  return done({
    imageID: image.id,
    fromImageID: intent.source === null ? null : toImageID(intent.source.imageID),
    profile: intent.profile,
    model: intent.model,
    size: sent.size,
    fileID: sent.staged,
  });
}

// Whether the provider may charge for the draw: for a picture, for a refusal or a failure that it
// billed, and for a draw that may have gone with no answer.
function canBeBilled(outcome: DrawOutcome): boolean {
  if (outcome.kind !== 'done') {
    return outcome.mayHaveGone === true;
  }

  const sent = outcome.sent;

  return sent === null || sent.kind === 'drawn' || sent.isBilled;
}
