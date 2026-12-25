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
const NO_SOURCE = { sourceFileID: null, isFromCodeAlone: false };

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

    const from =
      image.source === 'file' && call !== null
        ? await readSourceFile(tx, log, source, { call, eventIDOf })
        : NO_SOURCE;

    staged.set(image.imageID, {
      kind: 'present',
      content: picture.bytes,
      prompt: fields?.prompt ?? null,
      references: fields?.references ?? null,
      ...from,
    });
  }

  return staged;
}

const importFields = z.object({ input: z.object({ file: z.string().optional() }) });
const importPayload = z.object({ fields: importFields });
const codeInput = z.object({ files: z.array(z.unknown()).default([]) });
const codeFields = z.object({ input: codeInput });

// v1 kept files beside these that no program wrote, such as one saved from a mail.
const codeTool = z.object({ tool: z.literal('code.run') });
const codePayload = z.object({ fields: codeFields, payload: codeTool });

interface ImportCall {
  readonly call: number;
  readonly eventIDOf: (sequence: number) => string;
}

// The file that an import's call named, once the import of code runs brought it, and whether the code
// run that wrote it was given a file of its own.
async function readSourceFile(
  tx: ReadTransaction,
  log: EventLog,
  source: V1ImagesSource,
  from: ImportCall,
): Promise<Pick<Extract<StagedImage, { kind: 'present' }>, 'isFromCodeAlone' | 'sourceFileID'>> {
  const called = await readOpened(tx, log, from.eventIDOf(from.call));

  const asked = importPayload.safeParse(called);
  const shortID = asked.success ? asked.data.fields.input.file : undefined;

  if (shortID === undefined) {
    return NO_SOURCE;
  }

  const subject = await log.resolveShortID(tx, shortID);

  const codeCall = source.codeCalls.get(shortID) ?? null;
  const ran = codeCall === null ? null : await readOpened(tx, log, from.eventIDOf(codeCall));
  const code = codePayload.safeParse(ran);

  return {
    sourceFileID: subject?.type === FILE_SUBJECT_TYPE ? subject.id : null,
    isFromCodeAlone: code.success && code.data.fields.input.files.length === 0,
  };
}

async function readOpened(tx: ReadTransaction, log: EventLog, eventID: string): Promise<unknown> {
  const read = await log.readPayload(tx, eventID);

  return read.kind === 'present' ? read.payload : null;
}
