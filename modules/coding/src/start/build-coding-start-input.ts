import { choiceText, uniqueItems } from '@heynixie/tools/definition';
import { z } from 'zod';
import type { CodingSettings } from '../types';
import type { CodingStartInput } from './build-coding-start-schema';
import { wakeEvents, wakeEventsNote } from './wake-events';

// The schema of the `coding.start` tool, as the model reads it.
export function buildCodingStartInput(settings: CodingSettings): z.ZodType<CodingStartInput> {
  const wake = uniqueItems(z.array(z.enum([...wakeEvents]))).exactOptional();

  return z.strictObject({
    name: z
      .string()
      .min(1)
      .max(80)
      .describe('A short name for the task, up to 80 characters, such as "Fix login bug".'),
    brief: z
      .string()
      .min(1)
      .max(8000)
      .describe(
        'With repo, everything the coding agent needs, up to 8,000 characters, because it ' +
          'gets nothing else. With session, a note on the task for you, which the session ' +
          'never gets.',
      ),
    repo: z
      .strictObject({
        url: z
          .string()
          .describe(
            'The https:// or ssh URL of the git repository, such as ' +
              'https://github.com/example/app.git.',
          ),
        ref: z.string().describe('The branch, tag or commit to check out, such as main.'),
      })
      .exactOptional()
      .describe('The repository to start a new session on. Give repo or session, never both.'),
    target: choiceText(settings.targets.map((target) => `${target.daemon}/${target.target}`))
      .exactOptional()
      .describe('With repo, the machine the session runs on. Leave it out for the usual one.'),
    agent: z
      .string()
      .exactOptional()
      .describe(
        'With repo, the coding agent to run, such as claude. Leave it out for the usual one.',
      ),
    model: z
      .string()
      .exactOptional()
      .describe("With repo, the model the coding agent runs on. Leave it out for the agent's own."),
    session: z
      .string()
      .exactOptional()
      .describe(
        'The ID of a running session to join, as coding.list_sessions shows it, such as ' +
          's2k7m4p9qa. Joining sends it nothing. Give repo or session, never both.',
      ),
    wake: wake.describe(
      `The session events that wake you. ${wakeEventsNote} Defaults for a new session: ${JSON.stringify(settings.wake.started)}. Defaults when joining: ${JSON.stringify(settings.wake.joined)}.`,
    ),
  });
}
