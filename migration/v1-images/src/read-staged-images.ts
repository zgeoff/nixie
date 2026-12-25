import type { EventLog } from '@heynixie/events';
import { FILE_SUBJECT_TYPE } from '@heynixie/files';
import type { ReadTransaction } from '@heynixie/storage';
import { z } from 'zod';
import type { StagedImage, V1ImagesSource } from './types.ts';

const resultFields = z.object({
  prompt: z.string().optional(),
  references: z.array(z.string()).optional(),
});

const resultPayload = z.object({ fields: z.object({ result: resultFields }) });

// What the staged history holds of each v1 image, by its v1 ID. Throws when the history holds a result
// but not its picture, which only damage leaves.
export async function readStagedImages(
  tx: ReadTransaction,
  log: EventLog,
  source: V1ImagesSource,
  eventIDOf: (sequence: number) => string,
): Promise<ReadonlyMap<string, StagedImage>> {
  const staged = new Map<string, StagedImage>();

  for (const image of source.images) {
    const eventID = eventIDOf(image.sequence);

    const result = await log.readPayload(tx, eventID);

    if (result.kind === 'erased') {
      staged.set(image.imageID, {
        kind: 'gone',
        reason: result.erasedAtMs === null ? 'lost' : 'forgotten',
      });

      continue;
    }

    const picture = await log.readAttachment(tx, `${eventID}:${String(image.position)}`);

    if (result.kind !== 'present' || picture.kind !== 'present') {
      throw new Error(
        `the picture of v1 record ${String(image.sequence)} reads as ${picture.kind}, in a record that reads as ${result.kind}`,
      );
    }

    const parsed = resultPayload.safeParse(result.payload);
    const fields = parsed.success ? parsed.data.fields.result : null;
    const call = source.calls.get(image.sequence) ?? null;

    const sourceFileID =
      image.source === 'file' && call !== null
        ? await readSourceFileID(tx, log, eventIDOf(call))
        : null;

    staged.set(image.imageID, {
      kind: 'present',
      content: picture.bytes,
      prompt: fields?.prompt ?? null,
      references: fields?.references ?? null,
      sourceFileID,
    });
  }

  return staged;
}

const importFields = z.object({ input: z.object({ file: z.string().optional() }) });
const importPayload = z.object({ fields: importFields });

// The file that an import's call named, once the import of code runs brought it.
async function readSourceFileID(
  tx: ReadTransaction,
  log: EventLog,
  callEventID: string,
): Promise<string | null> {
  const called = await log.readPayload(tx, callEventID);

  const payload = called.kind === 'present' ? called.payload : null;
  const asked = importPayload.safeParse(payload);
  const shortID = asked.success ? asked.data.fields.input.file : undefined;

  if (shortID === undefined) {
    return null;
  }

  const subject = await log.resolveShortID(tx, shortID);

  return subject?.type === FILE_SUBJECT_TYPE ? subject.id : null;
}
