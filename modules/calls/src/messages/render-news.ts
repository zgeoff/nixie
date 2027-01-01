import { match } from 'ts-pattern';
import type { CallEnd } from '../types.ts';

export interface ShownNews {
  readonly what: 'started' | 'rang' | 'answered' | 'unreached' | 'ended';
  readonly callID: string;
  readonly threadID: string;
  readonly ownerName: string;
  readonly endedBy: CallEnd | null;
  readonly minutes: number | string;
  readonly hasSummary: boolean;
  readonly reason: string | null;
}

// What the inbox that rang reads as its ring is answered or ends.
export function renderNews(news: ShownNews): string {
  const name = news.ownerName;

  return match(news.what)
    .with(
      'started',
      () =>
        `${name} started a call, ${news.callID}. It runs on a thread of its own, ${news.threadID}. Pass something to it with calls_brief, or end this turn with nothing said.`,
    )
    .with('rang', () =>
      news.reason === null
        ? `You rang ${name}. The call, ${news.callID}, runs on a thread of its own, ${news.threadID}.`
        : `An agent rang ${name}. The call, ${news.callID}, runs on a thread of its own, ${news.threadID}. The reason for the call:\n${news.reason}`,
    )
    .with('answered', () => `${name} answered the call ${news.callID}.`)
    .with(
      'unreached',
      () =>
        `The ring of the call ${news.callID} reached no browser, so ${name} never saw it. Send a message instead.`,
    )
    .with('ended', () => renderEnded(news))
    .exhaustive();
}

function renderEnded(news: ShownNews): string {
  const outcome = `The call ${news.callID} ended ${renderEndedBy(news.endedBy, news.ownerName)}`;

  if (news.minutes === 0) {
    return `${outcome}.`;
  }

  const after = `${outcome}, after ${String(news.minutes)} min.`;

  return news.hasSummary ? `${after} Its summary follows.` : after;
}

function renderEndedBy(endedBy: CallEnd | null, name: string): string {
  return match(endedBy)
    .with('you', () => `when ${name} hung up`)
    .with('nixie', () => 'when you hung up')
    .with('missed', () => `because ${name} did not answer`)
    .with('declined', () => `because ${name} declined`)
    .with('dropped', null, () => 'because the connection dropped')
    .exhaustive();
}
