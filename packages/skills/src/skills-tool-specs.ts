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
  {
    name: 'skills_write',
    operation: 'skills.write',
    sources: () => [],
    description:
      'Creates or replaces a skill with all its files and returns applied with its version. Use ' +
      'it to save steps that work for a recurring job. To replace a skill, read it with ' +
      'skills_read and give its version; if the skill changed since, nothing is written and ' +
      'stale names the current version. To change one file, use skills_edit. In the SKILL.md frontmatter, ' +
      'you can list up to 64 exact tool names under covered-tools. If you haven’t read the ' +
      'skill yet, your first valid call to one of those tools may show you the skill instead of ' +
      'running the tool. Read it before deciding whether to retry. For a skill that lists ' +
      'tools, limit the body to 24,000 characters. Each file can hold up to 1 MiB and the whole ' +
      'skill up to 10 MiB.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        name: {
          type: 'string',
          description:
            "The skill's name, which its folder takes, in lowercase words joined by hyphens, " +
            'up to 64 characters, such as invoice-format.',
        },
        version: {
          type: 'string',
          description:
            'The version of the skill you read with skills_read. Leave it out for a new skill.',
        },
        files: {
          type: 'array',
          minItems: 1,
          description:
            'Every file of the skill, because the set replaces the whole skill. SKILL.md ' +
            'opens with YAML frontmatter between --- lines that holds the name and a ' +
            'description, up to 1,024 characters, of when to use the skill.',
          items: {
            type: 'object',
            additionalProperties: false,
            properties: {
              path: {
                type: 'string',
                description:
                  "The file's path inside the skill's folder, such as SKILL.md or references/fields.md.",
              },
              text: { type: 'string', description: "The file's whole text." },
            },
            required: ['path', 'text'],
          },
        },
      },
      required: ['name', 'files'],
    },
  },
  {
    name: 'skills_edit',
    operation: 'skills.edit',
    sources: () => [],
    description:
      'Edits one file of a skill and returns the new version. Use it to correct or extend a ' +
      'file you read with skills_read. To create a skill or replace the whole set of files, use ' +
      'skills_write. Give body or append. If the skill changed since you read it, nothing is ' +
      'written and stale names the current version. Each file can hold up to 1 MiB and the ' +
      'skill up to 10 MiB.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        name: {
          type: 'string',
          description: 'The name of a skill on your skill list, such as invoice-format.',
        },
        version: {
          type: 'string',
          description: 'The version of the skill you read with skills_read.',
        },
        path: {
          type: 'string',
          description:
            'The file you read, such as references/fields.md or SKILL.md for the whole file including its header. Leave it out to edit just the instructions.',
        },
        body: {
          type: 'string',
          description: 'The replacement text, such as "Sort by date." Leave it out to append.',
        },
        append: {
          type: 'string',
          description:
            'Text to add at the end, such as a final paragraph. Start it with a newline for a new line.',
        },
      },
      required: ['name', 'version'],
    },
  },
  {
    name: 'skills_retire',
    operation: 'skills.retire',
    sources: () => [],
    description:
      'Retires a skill you wrote or restores one you retired, and returns its name and whether ' +
      'it is retired. Use it to take an obsolete procedure off your skill list without losing ' +
      'its files. You cannot retire a skill from the definitions folder.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        name: {
          type: 'string',
          description: 'The name of a skill you wrote, such as invoice-format.',
        },
        retired: {
          type: 'boolean',
          description: 'Leave out to retire the skill. Give false to restore it.',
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
