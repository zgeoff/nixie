import type { JSONObject } from '@heynixie/log/records';
import type { CodingSettings } from '../types';
import { wakeEvents, wakeEventsNote } from './wake-events';

// The JSON schema of the `coding.start` tool, as the model reads it.
export function buildCodingStartInput(settings: CodingSettings): JSONObject {
  return {
    type: 'object',
    properties: {
      name: {
        type: 'string',
        minLength: 1,
        maxLength: 80,
        description: 'A short name for the task, up to 80 characters, such as "Fix login bug".',
      },
      brief: {
        type: 'string',
        minLength: 1,
        maxLength: 8000,
        description:
          'With repo, everything the coding agent needs, up to 8,000 characters, because it ' +
          'gets nothing else. With session, a note on the task for you, which the session ' +
          'never gets.',
      },
      repo: {
        type: 'object',
        properties: {
          url: {
            type: 'string',
            description:
              'The https:// or ssh URL of the git repository, such as ' +
              'https://github.com/example/app.git.',
          },
          ref: {
            type: 'string',
            description: 'The branch, tag or commit to check out, such as main.',
          },
        },
        required: ['url', 'ref'],
        additionalProperties: false,
        description: 'The repository to start a new session on. Give repo or session, never both.',
      },
      target: {
        type: 'string',
        enum: settings.targets.map((target) => `${target.daemon}/${target.target}`),
        description: 'With repo, the machine the session runs on. Leave it out for the usual one.',
      },
      agent: {
        type: 'string',
        description:
          'With repo, the coding agent to run, such as claude. Leave it out for the usual one.',
      },
      model: {
        type: 'string',
        description:
          "With repo, the model the coding agent runs on. Leave it out for the agent's own.",
      },
      session: {
        type: 'string',
        description:
          'The ID of a running session to join, as coding.list_sessions shows it, such as ' +
          's2k7m4p9qa. Joining sends it nothing. Give repo or session, never both.',
      },
      wake: {
        type: 'array',
        items: { type: 'string', enum: [...wakeEvents] },
        uniqueItems: true,
        description: `The session events that wake you: ${wakeEventsNote} Leave it out for the usual set.`,
      },
    },
    required: ['name', 'brief'],
    additionalProperties: false,
  };
}
