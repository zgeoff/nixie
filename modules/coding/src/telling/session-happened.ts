import { field } from '@heynixie/kernel';
import { threads } from '@heynixie/threads';
import { P, match } from 'ts-pattern';
import { z } from 'zod';
import { SESSION_SUBJECT_TYPE } from '../constants.ts';

const value = z.object({
  codingID: field.id(SESSION_SUBJECT_TYPE),
  name: field.outsideText().nullable(),
  what: z.enum([
    'waiting',
    'idle',
    'ended',
    'gone',
    'progress',
    'blocked',
    'decision',
    'answered',
    'unanswered',
    'lost',
  ]),

  // What the session said: its question, its note, its answer or its last reply.
  text: field.outsideText().nullable(),
});

// The one message a session causes. nixie writes the words around what the session says.
export const sessionHappened = threads.messages.type({
  value,
  formatWords: (shown) => {
    const session = `the coding session ${shown.codingID}, ${shown.name ?? 'which has no name now'},`;

    return formatHappened({ session, what: shown.what, text: shown.text });
  },
  formatUserWords: (shown) =>
    formatHappened({
      session: `the coding session ${shown.name ?? 'whose name is gone'}`,
      what: shown.what,
      text: shown.text,
    }),
});

type Happened = z.infer<typeof value>;

interface Words extends Pick<Happened, 'what' | 'text'> {
  readonly session: string;
}

function formatHappened(words: Words): string {
  const text = words.text;
  const session = words.session;
  const opening = `${session.charAt(0).toUpperCase()}${session.slice(1)}`;
  const said = text === null ? '.' : `: ${text}`;

  return match(words.what)
    .with('waiting', () =>
      text === null
        ? `${opening} waits for an answer.`
        : `${opening} waits for an answer. It asks: ${text}`,
    )
    .with('idle', () => `${opening} is idle now.`)
    .with('gone', () => `${opening} is out of reach now. nixie still follows it.`)
    .with('ended', () =>
      text === null
        ? `${opening} ended, and nixie has no last reply from it.`
        : `${opening} ended. Its last reply: ${text}`,
    )
    .with(
      P.union('progress', 'blocked', 'decision'),
      (label) => `${opening} sent a ${label} note${said}`,
    )
    .with('answered', () => `${opening} answered${said}`)
    .with('unanswered', () => `${opening} did not answer${said}`)
    .with(
      'lost',
      () =>
        `nixie can't tell whether ${session} started, so it follows none. Look for it in the coding service.`,
    )
    .exhaustive();
}
