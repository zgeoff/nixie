import type { EventLog } from '@heynixie/events';
import { importEvents } from '@heynixie/events/import';
import { buildImageImportEvents } from '@heynixie/images/import';
import { mintImportShortIDs } from '@heynixie/kernel/import';
import type { ReadTransaction } from '@heynixie/storage';
import type {
  FeatureImporter,
  ImportReport,
  StagedStore,
  V1Source,
} from '@heynixie/v1-import/extension';
import { collectImageRefusals } from './collect-image-refusals.ts';
import { collectImagesPlan } from './collect-images-plan.ts';
import { FILE_SHORT_ID_PREFIX } from './constants.ts';
import { readImageMismatches } from './read-image-mismatches.ts';
import { readStagedImages } from './read-staged-images.ts';
import { readStagedNames } from './read-staged-names.ts';
import { readStagedQuotes } from './read-staged-quotes.ts';
import { readV1ImagesSource } from './read-v1-images-source.ts';
import type { ImagesPlan } from './types.ts';

// Copies each v1 image into the library under the ID the model saw. Forgetting a copy erases the v1
// records it came from. It runs after the import of code runs, whose files some images came from.
export function v1Images(): FeatureImporter {
  return {
    name: 'images',
    tables: ['images'],
    check: (source) => Promise.resolve(readRefusals(source)),
    run: (source, target) => runImagesImport(source, target),
    verify: async (source, target) => {
      const plan = await target.read((tx, log) =>
        readPlan(tx, log, { source, target, newFileShortID: () => FILE_SHORT_ID_PREFIX }),
      );

      return readImageMismatches(target, plan, readV1ImagesSource(source).images);
    },
  };
}

function readRefusals(source: V1Source) {
  try {
    return collectImageRefusals(readV1ImagesSource(source));
  } catch (error) {
    return [
      {
        code: 'source-damaged',
        detail: `the v1 images can't be read: ${error instanceof Error ? error.message : String(error)}. Restore the v1 data from a backup taken by v1, and import again.`,
      },
    ];
  }
}

async function runImagesImport(source: V1Source, target: StagedStore): Promise<ImportReport> {
  const images = readV1ImagesSource(source).images;

  const read = await target.read(async (tx, log) => {
    const newFileShortID = await mintImportShortIDs(tx, log, {
      prefix: FILE_SHORT_ID_PREFIX,
      count: images.length,
      ids: { bytes: (count) => crypto.getRandomValues(new Uint8Array(count)) },
    });

    const plan = await readPlan(tx, log, { source, target, newFileShortID });

    // One write brings every image, so the first one says whether an earlier try did.
    const [first] = plan.pictures;
    const earlier = first === undefined ? null : await log.resolveShortID(tx, first.shortID);

    return { plan, isImported: earlier !== null };
  });

  const plan = read.plan;
  const imported = read.isImported ? 0 : plan.pictures.length;

  if (!read.isImported) {
    await writePictures(target, plan);
  }

  return {
    counts: {
      images: imported,
      bytesCopied: plan.pictures.reduce((sum, picture) => sum + picture.content.byteLength, 0),
      imagesForgotten: plan.left.forgotten,
      imagesLost: plan.left.lost,
      alreadyImported: plan.pictures.length - imported,
    },
    accounted: plan.accounted,
    excluded: plan.excluded,
  };
}

interface PlanReads {
  readonly source: V1Source;
  readonly target: Pick<StagedStore, 'actors' | 'eventIDOf'>;
  readonly newFileShortID: () => string;
}

async function readPlan(tx: ReadTransaction, log: EventLog, reads: PlanReads): Promise<ImagesPlan> {
  const source = readV1ImagesSource(reads.source);
  const eventIDOf = reads.target.eventIDOf;

  return collectImagesPlan({
    source,
    staged: await readStagedImages(tx, log, source, eventIDOf),
    names: await readStagedNames(tx, log, source.names, eventIDOf),
    quotes: await readStagedQuotes(tx, log, source, eventIDOf),
    assistantID: reads.target.actors.assistantID,
    eventIDOf,
    newID: () => crypto.randomUUID(),
    newFileShortID: reads.newFileShortID,
  });
}

// Writes the bytes of each picture, and then the events that name them.
async function writePictures(target: StagedStore, plan: ImagesPlan): Promise<void> {
  const events = buildImageImportEvents(plan.pictures, () => crypto.randomUUID());

  for (const content of events.contents) {
    await target.files.write(content.fileID, content.sealed);
  }

  const result = await target.write((tx, log) => importEvents(tx, log, events.records));

  if (result.kind !== 'imported') {
    throw new Error(`the event log refused an imported image (${result.reason}): ${result.detail}`);
  }
}
