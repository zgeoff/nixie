import type { JsonObject, Ref } from '@heynixie/core';
import { isRecord } from '@zgeoff/std';
import { SKILL_SUBJECT_TYPE } from './constants.ts';

// A tool the model loop offers, which it answers by calling the named operation with the model's
// input as it is.
export interface SkillsToolSpec {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: JsonObject;
  readonly operation: string;

  // The skill whose instructions a result gives the model, which the gate counts as read.
  readonly sources?: (value: unknown) => readonly Ref[];
}

export const SKILLS_TOOL_SPECS: readonly SkillsToolSpec[] = [
  {
    name: 'skills_read',
    operation: 'skills.read',
    sources: (value) => collectReadSources(value),
    description:
      'Reads a skill on your list and returns its current version and either its ' +
      'instructions and list of other files or one of those files. Use it when the ' +
      'work in front of you matches the description of a skill on your list, before you ' +
      'start, and follow what it says. A skill grants nothing, so each action it describes ' +
      'is an ordinary tool call.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        name: {
          type: 'string',
          description: 'The name of a skill on your skill list, such as invoice-format.',
        },
        path: {
          type: 'string',
          description:
            "A file inside the skill's folder, such as references/fields.md. Leave it out for " +
            "the skill's instructions.",
        },
      },
      required: ['name'],
    },
  },
];

// Only the instructions count as reading a skill: a file or a miss leaves it unread.
function collectReadSources(value: unknown): readonly Ref[] {
  return isRecord(value) && value['kind'] === 'skill' && typeof value['skill'] === 'string'
    ? [{ type: SKILL_SUBJECT_TYPE, id: value['skill'] }]
    : [];
}
