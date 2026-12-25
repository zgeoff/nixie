import type { ThreadsService } from '@heynixie/threads';
import { P, match } from 'ts-pattern';
import { z } from 'zod';

type RecordedMessage = Awaited<ReturnType<ThreadsService['readRecord']>>[number];

export interface MessageWording {
  readonly zone: string;
  readonly userWord: string;
  readonly threadWord: string;
}

const MAX_SHOWN_CHARS = 120;
const saidText = z.object({ text: z.string() });

// Who wrote a message, when, and its first words. Null for a message that a feature delivered,
// because it can hold a stranger's words, and for one that is forgotten or damaged.
export function formatMessageWords(
  message: Pick<RecordedMessage, 'from' | 'atMs' | 'value'>,
  wording: MessageWording,
): string | null {
  const said = saidText.safeParse(message.value);
  const writer = pickWriter(message.from, wording);

  if (!said.success || writer === null) {
    return null;
  }

  const text = said.data.text.replaceAll(/\s+/gu, ' ').trim();

  const shown =
    text.length > MAX_SHOWN_CHARS ? `${text.slice(0, MAX_SHOWN_CHARS).toWellFormed()}…` : text;

  return `${writer}, ${formatWhen(message.atMs, wording.zone)}: "${shown}"`;
}

function pickWriter(from: RecordedMessage['from'], wording: MessageWording): string | null {
  return match(from)
    .with({ kind: P.union('user', 'heard') }, () => wording.userWord)
    .with({ kind: 'thread' }, () => wording.threadWord)
    .with({ kind: P.union('actor', 'feature') }, () => null)
    .exhaustive();
}

function formatWhen(atMs: number, zone: string): string {
  const day = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(atMs);

  const time = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    hour: '2-digit',
    minute: '2-digit',
  }).format(atMs);

  return `${day} ${time}`;
}
