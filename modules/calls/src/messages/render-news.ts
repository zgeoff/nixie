import { match } from 'ts-pattern';
import type { CallEnd } from '../types.ts';

export interface ShownNews {
  readonly what: 'answered' | 'unreached' | 'ended';
  readonly callID: string;
  readonly ownerName: string;
  readonly endedBy: CallEnd | null;
}

// What the inbox that rang reads as its ring is answered or ends. The web client finds the parts of
// this text by its words, to show them without the IDs, so the two change together.
export function renderNews(news: ShownNews): string {
  const name = news.ownerName;

  return match(news.what)
    .with('answered', () => `${name} answered the call ${news.callID}.`)
    .with(
      'unreached',
      () =>
        `The ring of the call ${news.callID} reached no browser, so ${name} never saw it. Send a message instead.`,
    )
    .with(
      'ended',
      () => `The call ${news.callID} ended ${renderEndedBy(news.endedBy, news.ownerName)}.`,
    )
    .exhaustive();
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
