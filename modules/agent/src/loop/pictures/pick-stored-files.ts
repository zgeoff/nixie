import { z } from 'zod';
import type { Opened } from '../turn/types.ts';

const storedFile = z.object({
  id: z.string(),
  name: z.string(),
  mediaType: z.string(),
  bytes: z.int(),
  durationMs: z.number().nullable(),
});

export type StoredFile = z.infer<typeof storedFile>;

// What a record keeps of the files it names: files holds those a message brought, and pictures
// those that a tool or a feature showed.
export function pickStoredFiles(
  opened: Opened | undefined,
  key: 'files' | 'pictures',
): readonly StoredFile[] {
  const kept = opened?.kind === 'present' ? opened.payload[key] : [];
  const stored = z.array(storedFile).safeParse(kept);

  return stored.success ? stored.data : [];
}
