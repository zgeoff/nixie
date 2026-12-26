import { field } from '@heynixie/kernel';
import { z } from 'zod';
import {
  BRIEF_CHARS,
  NAME_CHARS,
  SESSION_SUBJECT_TYPE,
  WATCHED_EVENTS_TEXT,
} from '../constants.ts';
import { watchField } from '../sessions/watch-field.ts';
import type { CodingSettings } from '../types.ts';
import { parseRepository } from './parse-repository.ts';

export type StartInput = z.output<ReturnType<typeof buildStartInput>>;

// A start gives a repository, and a join gives a session and nothing that only a new one takes. The
// text names the usual events, which come from the settings. The machines can change while nixie
// runs, so the text says where they are listed.
export function buildStartInput(settings: Pick<CodingSettings, 'wakeStarted' | 'wakeJoined'>) {
  return buildFields(settings).superRefine((input, ctx) => {
    if ((input.repo === undefined) === (input.session === undefined)) {
      ctx.addIssue({
        code: 'custom',
        path: ['repo'],
        message: 'give repo for a new session, or session to join one',
      });
    }

    if (input.repo !== undefined && parseRepository(input.repo.url).kind === 'invalid') {
      ctx.addIssue({
        code: 'custom',
        path: ['repo', 'url'],
        message: 'write an https, ssh or user@host:path address',
      });
    }

    for (const name of NEW_ONLY) {
      if (input.session !== undefined && input[name] !== undefined) {
        ctx.addIssue({
          code: 'custom',
          path: [name],
          message: 'leave this out to join a session, which has its own',
        });
      }
    }
  });
}

const NEW_ONLY = ['target', 'agent', 'model'] as const;

function buildFields(settings: Pick<CodingSettings, 'wakeStarted' | 'wakeJoined'>) {
  const started = JSON.stringify(settings.wakeStarted);
  const joined = JSON.stringify(settings.wakeJoined);

  return z.strictObject({
    name: z
      .string()
      .trim()
      .min(1)
      .max(NAME_CHARS)
      .describe('A short name for the work, such as "Seed calculator".'),
    brief: z
      .string()
      .max(BRIEF_CHARS)
      .regex(/\S/u, 'say what to do')
      .describe(
        'For a new session, its first input, word for word: what to do, how to tell that it is done, and everything else the coding agent needs. It gets nothing else from you, and sees nothing of this conversation. For one you join, a note for you and {{ owner.name }} that the session never sees.',
      ),
    repo: z
      .strictObject({
        url: z
          .string()
          .trim()
          .describe(
            'The https, ssh or user@host:path address, such as https://code.example/garden/tools.git.',
          ),
        ref: z
          .string()
          .trim()
          .min(1)
          .regex(/^[^-\s]\S*$/u, 'write a branch, a tag or a commit')
          .describe('The branch, tag or commit to start from, such as main.'),
      })
      .exactOptional()
      .describe('The repository of a new session. Give this or session.'),
    target: z
      .string()
      .trim()
      .exactOptional()
      .describe(
        'The machine to run on, as daemon/target, such as studio/default. {{ owner.nameAtSentenceStart }} chose the machines you may use, and can change them at any time. The refusal of any other machine names each one you may use. Leave it out for the usual one.',
      ),
    agent: z
      .string()
      .trim()
      .min(1)
      .exactOptional()
      .describe('The coding agent to run. Leave it out for the usual one.'),
    model: z
      .string()
      .trim()
      .min(1)
      .exactOptional()
      .describe('The model of the agent. Leave it out for its own.'),
    session: field
      .id(SESSION_SUBJECT_TYPE)
      .exactOptional()
      .describe('A session to join, as coding_find_sessions gives it. Give this or repo.'),
    watch: watchField
      .exactOptional()
      .describe(
        `Which events wake you: ${WATCHED_EVENTS_TEXT} Leave it out for the usual ones: ${started} for a new session, and ${joined} for one you join.`,
      ),
  });
}
