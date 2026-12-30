import type { ThreadsService } from '@heynixie/threads';
import { P, match } from 'ts-pattern';
import { z } from 'zod';
import { isTimeZone } from '../start/is-time-zone.ts';

type RecordedMessage = Awaited<ReturnType<ThreadsService['readRecord']>>[number];

export type MessageSender = Pick<RecordedMessage['from'], 'kind'>;

export interface MessageWording {
  readonly zone: string;
  readonly userWord: string;
  readonly threadWord: string;
}

const MAX_SHOWN_CHARS = 120;

const saidText = z.object({
  text: z.string(),
  zone: z.string().optional(),
  writtenAtMs: z.number().min(-8_640_000_000_000_000).max(8_640_000_000_000_000).optional(),
});

// Who wrote a message, when, and its first words. Null for a message that a feature delivered,
// because it can hold a stranger's words, and for one that is forgotten or damaged.
export function formatMessageWords(
  message: Pick<RecordedMessage, 'atMs' | 'value'> & { readonly from: MessageSender },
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

  const zone = said.data.zone;
  const atMs = said.data.writtenAtMs ?? message.atMs;

  const when =
    zone !== undefined && isTimeZone(zone)
      ? `${formatWhen(atMs, zone)} ${zone}`
      : formatWhen(atMs, wording.zone);

  return `${writer}, ${when}: "${shown}"`;
}

function pickWriter(from: MessageSender, wording: MessageWording): string | null {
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
