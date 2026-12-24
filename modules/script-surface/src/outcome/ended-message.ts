import { threads } from '@heynixie/threads';
import type { Shown } from '@heynixie/threads';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { outcomeSchema } from './outcome-schema.ts';

const ended = z.object({
  ...outcomeSchema.shape,
  state: z.enum(['returned', 'threw', 'stopped']),

  // An answer it heard was private, so the message gives none of its words.
  isPrivate: z.boolean(),
});

// The end of a script whose caller had gone on.
export const endedMessage = threads.messages.type({
  value: ended,
  isForThread: true,
  formatWords: formatEnded,
});

type Ended = z.infer<typeof ended>;

function formatEnded(shown: Shown<Ended>): string {
  const how = match(shown.state)
    .with('returned', () => 'has finished')
    .with('threw', () => 'has ended with an error')
    .with('stopped', () => 'was stopped')
    .exhaustive();

  const actions = shown.actions.map(
    (action) =>
      `- ${action.operation}: ${action.became}, ${String(action.times)} time${action.times === 1 ? '' : 's'}${action.why === undefined ? '' : `: ${action.why}`}`,
  );

  return [
    `A script that you started ${how}.`,
    ...(shown.isPrivate ? ['It read something private, so its words are left out here.'] : []),
    ...(shown.why === undefined ? [] : [`Why: ${shown.why}`]),
    ...(shown.result === undefined ? [] : [`It returned: ${formatResult(shown.result)}`]),
    ...(actions.length === 0 ? [] : ['What it did:', ...actions]),
  ].join('\n');
}

function formatResult(result: unknown): string {
  return typeof result === 'string' ? result : JSON.stringify(result);
}
