import type { TextSource, WakeMailSource, WakeSources } from '../types';

export function buildWakeSources(
  mail: readonly WakeMailSource[],
  texts: readonly TextSource[],
): WakeSources {
  const bad = mail.find((entry) => entry.key.includes(':'));

  if (bad !== undefined) {
    throw new Error(`the key of an own mailbox holds no colon: ${bad.key}`);
  }

  const mailboxes = new Map(mail.map((entry) => [entry.key, entry.source]));
  const phones = new Map(texts.map((entry) => [entry.sourceID, entry]));

  if (mailboxes.size !== mail.length || phones.size !== texts.length) {
    throw new Error('a wake source repeats a mailbox key or text source ID');
  }

  return { mail: mailboxes, texts: phones };
}
