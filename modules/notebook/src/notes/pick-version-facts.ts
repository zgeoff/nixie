import { z } from 'zod';

const versionFacts = z.object({
  characters: z.int(),
  model: z.string().nullable(),
  threadID: z.string().nullable(),
});

export type VersionFacts = z.infer<typeof versionFacts>;

export interface KnownVersionFacts extends Omit<VersionFacts, 'characters'> {
  readonly characters: number | null;
}

// What a version keeps in clear: its length, and the thread that wrote it with the model it ran on.
// Facts that can't be read are left out, and the version still shows.
export function pickVersionFacts(clearJSON: string): KnownVersionFacts {
  const parsed = versionFacts.safeParse(JSON.parse(clearJSON));

  return parsed.success ? parsed.data : { characters: null, model: null, threadID: null };
}
