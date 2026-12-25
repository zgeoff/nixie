import type { EventLog, SubjectRef } from '@heynixie/events';
import type { ReadTransaction } from '@heynixie/storage';
import { z } from 'zod';
import type { StagedInputs, V1CodeSource } from '../types.ts';

// A v1 call of code.run names each input by one ID. The import brings no page and no stored image,
// so a forget can't reach one.
const inputEntry = z.object({ file: z.string().optional(), note: z.string().optional() });
const callInput = z.object({ files: z.array(inputEntry).default([]) });
const callFields = z.object({ input: callInput });
const calledTool = z.object({ tool: z.string().optional() });
const callPayload = z.object({ fields: callFields, payload: calledTool.optional() });

// What each v1 program that wrote a file had read, by the sequence of its tool result, from the
// record of the call. A program whose record is gone or can't be read has no entry.
export async function readStagedInputs(
  tx: ReadTransaction,
  log: EventLog,
  source: V1CodeSource,
  eventIDOf: (sequence: number) => string,
): Promise<ReadonlyMap<number, StagedInputs>> {
  const staged = new Map<number, StagedInputs>();

  for (const sequence of new Set(source.files.map((file) => file.sequence))) {
    const call = source.records.get(sequence)?.parent ?? null;

    if (call === null) {
      continue;
    }

    const read = await log.readPayload(tx, eventIDOf(call));

    const payload = read.kind === 'present' ? read.payload : null;
    const parsed = callPayload.safeParse(payload);

    if (!parsed.success) {
      continue;
    }

    const entries = parsed.data.fields.input.files;
    const subjects: SubjectRef[] = [];

    for (const entry of entries) {
      const note = entry.note === undefined ? null : await log.resolveShortID(tx, entry.note);

      if (note !== null) {
        subjects.push(note);
      }
    }

    staged.set(sequence, {
      fileIDs: entries.flatMap((entry) => (entry.file === undefined ? [] : [entry.file])),
      subjects,

      // v1 kept files here that no program wrote too, such as one saved from a mail.
      hadFiles: entries.length > 0 || parsed.data.payload?.tool !== 'code.run',
    });
  }

  return staged;
}
