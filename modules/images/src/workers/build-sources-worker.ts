import { FILE_SUBJECT_TYPE } from '@heynixie/files';
import type { Worker, WorkerContext } from '@heynixie/kernel';
import { IMAGE_SUBJECT_TYPE, SOURCES_EVERY_MS } from '../constants.ts';
import type { ImagesScope } from '../types.ts';

// Forgets each picture whose source is gone. Forgetting the source file takes the picture at once, so
// this follows a forget of the message or the code run that brought the file. Each picture goes in a
// write of its own, so a restart carries on with what is left.
export function buildSourcesWorker(): Worker<ImagesScope> {
  return {
    name: 'follow-sources',
    everyMs: SOURCES_EVERY_MS,
    runsWhileHeld: true,
    wakesOn: { forgets: true },
    work: forgetOrphans,
  };
}

async function forgetOrphans(context: WorkerContext<ImagesScope>): Promise<void> {
  const orphans = await context.read(async (tx) => {
    const kept = await tx.db
      .selectFrom('images_sources')
      .innerJoin('images_images', 'images_images.image_id', 'images_sources.image_id')
      .select(['images_sources.image_id', 'images_sources.file_id'])
      .where('images_images.is_forgotten', '=', 0)
      .execute();

    const gone = new Set<string>();

    for (const source of kept) {
      const isGone = await tx.readIsErased({ type: FILE_SUBJECT_TYPE, id: source.file_id });

      if (isGone) {
        gone.add(source.image_id);
      }
    }

    return gone;
  });

  for (const imageID of orphans) {
    if (context.closing.aborted) {
      return;
    }

    await context.write((tx) => tx.forget({ type: IMAGE_SUBJECT_TYPE, id: imageID }));
  }
}
