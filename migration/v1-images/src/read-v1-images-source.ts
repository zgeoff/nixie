import type { V1Source } from '@heynixie/v1-import/extension';
import { z } from 'zod';
import type { V1ImagesSource, V1Mark } from './types.ts';

const imageRow = z.object({
  image_id: z.string().min(1),
  uuid: z.string().min(1),
  sequence: z.int(),
  position: z.int().min(0),
  parent_id: z.string().nullable(),
  source: z.enum(['draw', 'file', 'photo']),
  source_seq: z.int().nullable(),
  is_pinned: z.int().min(0).max(1),
  profile: z.string().nullable(),
  model: z.string().nullable(),
  size: z.string().regex(/^[1-9]\d*x[1-9]\d*$/u),
  created_at: z.int(),
});

const callRow = z.object({ sequence: z.int(), parent: z.int().nullable() });
const codeCallRow = z.object({ file_id: z.string().min(1), parent: z.int().nullable() });

// Reads v1's images, the calls behind them, and the records that name and pin them. Throws when a row
// breaks v1's schema, which only a damaged source can hold.
export function readV1ImagesSource(source: V1Source): V1ImagesSource {
  const images = z
    .array(imageRow)
    .parse(
      source.all(
        'select image_id, uuid, sequence, position, parent_id, source, source_seq, is_pinned, profile, model, size, created_at from images order by sequence, position',
      ),
    );

  const calls = z
    .array(callRow)
    .parse(
      source.all(
        'select sequence, parent from records where sequence in (select sequence from images)',
      ),
    );

  const codeCalls = z
    .array(codeCallRow)
    .parse(
      source.all(
        'select code_files.file_id, records.parent from code_files join records on records.sequence = code_files.sequence',
      ),
    );

  return {
    images: images.map((row) => ({
      imageID: row.image_id,
      uuid: row.uuid,
      sequence: row.sequence,
      position: row.position,
      parentID: row.parent_id,
      source: row.source,
      sourceSequence: row.source_seq,
      isPinned: row.is_pinned === 1,
      profile: row.profile,
      model: row.model,
      size: row.size,
      createdAtMs: row.created_at,
    })),
    calls: new Map(calls.map((row) => [row.sequence, row.parent])),
    codeCalls: new Map(codeCalls.map((row) => [row.file_id, row.parent])),
    names: readMarks(source, 'image.named'),
    pins: readMarks(source, 'image.pinned'),
  };
}

const markRow = z.object({ sequence: z.int(), recorded_at: z.int(), payload: z.string() });
const markPayload = z.object({ image: z.string().min(1) });

function readMarks(source: V1Source, kind: string): readonly V1Mark[] {
  const rows = z
    .array(markRow)
    .parse(
      source.all(
        'select sequence, recorded_at, payload from records where kind = ? order by sequence',
        kind,
      ),
    );

  return rows.map((row) => ({
    sequence: row.sequence,
    atMs: row.recorded_at,
    imageID: markPayload.parse(JSON.parse(row.payload)).image,
  }));
}
