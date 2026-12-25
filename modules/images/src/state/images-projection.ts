import type { EventEnvelope, Projection } from '@heynixie/kernel';
import type { Transaction } from 'kysely';
import { match } from 'ts-pattern';
import { IMAGE_KINDS } from '../constants.ts';
import type { ImageRow, ImagesTables } from '../types.ts';
import { parseImagesClear } from './parse-images-clear.ts';

// Reads only what each event keeps in the clear, which a forget leaves, so a rebuild gives the same
// rows. A forgotten picture keeps its row, and so its place in the chain of edits.
export const IMAGES_PROJECTION: Projection<ImagesTables> = {
  name: 'images',
  version: 1,
  kinds: [
    IMAGE_KINDS.drawn,
    IMAGE_KINDS.imported,
    IMAGE_KINDS.named,
    IMAGE_KINDS.pinned,
    IMAGE_KINDS.unpinned,
    IMAGE_KINDS.connected,
    IMAGE_KINDS.disconnected,
  ],
  reset: async (db) => {
    await db.deleteFrom('images_images').execute();
    await db.deleteFrom('images_sources').execute();
    await db.deleteFrom('images_keys').execute();
  },
  apply: (db, event) => writeEvent(db, event, false),
  forget: (db, event) => writeEvent(db, event, true),
};

type ImagesDb = Transaction<ImagesTables>;

async function writeEvent(db: ImagesDb, event: EventEnvelope, isForgotten: boolean): Promise<void> {
  await match(parseImagesClear(event.kind, event.clear))
    .with({ kind: IMAGE_KINDS.drawn }, (drawn) =>
      writeImage(db, event, isForgotten, {
        origin: 'drawn',
        file_id: drawn.clear.file,
        from_image_id: drawn.clear.from,
        size: drawn.clear.size,

        // Only an import can count as a photo of the user's, so an edit of an edit never asks.
        has_photo: 0,
      }),
    )
    .with({ kind: IMAGE_KINDS.imported }, async (imported) => {
      await writeImage(db, event, isForgotten, {
        origin: 'imported',
        file_id: imported.clear.file,
        from_image_id: null,
        size: imported.clear.size,
        has_photo: imported.clear.hasPhoto ? 1 : 0,
      });

      for (const source of imported.clear.sources) {
        await db
          .insertInto('images_sources')
          .values({ image_id: event.subject.id, source_type: source.type, source_id: source.id })
          .onConflict((conflict) => conflict.doNothing())
          .execute();
      }
    })
    .with({ kind: IMAGE_KINDS.named }, () => writeNamed(db, event, isForgotten))
    .with({ kind: IMAGE_KINDS.pinned }, () => writePin(db, event, 1))
    .with({ kind: IMAGE_KINDS.unpinned }, () => writePin(db, event, 0))
    .with({ kind: IMAGE_KINDS.connected }, async (connected) => {
      const row = { subject_id: event.subject.id, ref: connected.clear.ref };

      await db
        .insertInto('images_keys')
        .values({ provider: connected.clear.provider, ...row })
        .onConflict((conflict) => conflict.column('provider').doUpdateSet(row))
        .execute();
    })
    .with({ kind: IMAGE_KINDS.disconnected }, async (disconnected) => {
      await db
        .deleteFrom('images_keys')
        .where('provider', '=', disconnected.clear.provider)
        .execute();
    })
    .exhaustive();
}

type MadeFields = Pick<ImageRow, 'origin' | 'file_id' | 'from_image_id' | 'size' | 'has_photo'>;

async function writeImage(
  db: ImagesDb,
  event: EventEnvelope,
  isForgotten: boolean,
  made: MadeFields,
): Promise<void> {
  await db
    .insertInto('images_images')
    .values({
      image_id: event.subject.id,
      seq: event.seq,
      ...made,
      is_pinned: 0,
      is_forgotten: isForgotten ? 1 : 0,
      made_at_ms: event.atMs,
      event_id: event.eventID,
      name_event_id: null,
    })
    .onConflict((conflict) =>
      conflict.column('image_id').doUpdateSet({ is_forgotten: isForgotten ? 1 : 0 }),
    )
    .execute();
}

async function writeNamed(db: ImagesDb, event: EventEnvelope, isForgotten: boolean): Promise<void> {
  if (isForgotten) {
    await db
      .updateTable('images_images')
      .set({ name_event_id: null })
      .where('name_event_id', '=', event.eventID)
      .execute();

    return;
  }

  await db
    .updateTable('images_images')
    .set({ name_event_id: event.eventID })
    .where('image_id', '=', event.subject.id)
    .execute();
}

async function writePin(db: ImagesDb, event: EventEnvelope, isPinned: 0 | 1): Promise<void> {
  await db
    .updateTable('images_images')
    .set({ is_pinned: isPinned })
    .where('image_id', '=', event.subject.id)
    .execute();
}
