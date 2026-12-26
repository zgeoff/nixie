import type { JsonObject } from '@heynixie/kernel';
import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { skillBodySchema } from '../schema/skill-body-schema.ts';
import type { SkillBody } from '../schema/skill-body-schema.ts';

const storedVersion = z.object({ body: skillBodySchema });

// The name and files of a written or edited skill, from its sealed payload. It throws
// UnreadableEventError for one that doesn't fit.
export function parseSkillBody(eventKind: string, payload: JsonObject): SkillBody {
  return parseStored(eventKind, storedVersion, payload).body;
}
