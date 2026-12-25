import { done } from '@heynixie/kernel';
import type { SkillsKit } from '../define-skills-kit.ts';
import { NOTICES_LIMIT, noticesInputSchema, noticesOutputSchema } from '../schema/constants.ts';
import type { SkillsParts } from '../types.ts';
import { collectNotices } from './collect-notices.ts';
import { READ_IMPACT } from './constants.ts';

export function buildListNotices(kit: SkillsKit, parts: SkillsParts) {
  return kit.operation({
    description:
      'Lists the versions of skills that the assistant saved with no question to you, newest first, each with whether you can still undo it.',
    input: noticesInputSchema,
    output: noticesOutputSchema,
    impact: () => READ_IMPACT,
    describe: () => ({ sentence: 'List the changes to skills', fields: [] }),
    apply: (_tx, input) =>
      done(
        collectNotices(
          parts.held.listWithChanges(),
          parts.isOwner,
          input.limit ?? NOTICES_LIMIT.default,
        ),
      ),
    sources: () => [],
  });
}
