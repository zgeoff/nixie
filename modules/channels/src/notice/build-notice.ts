import type { NoticeLevel, PushNotice } from '../types';
import { pickSentence } from './pick-sentence';

export interface NoticeFacts {
  readonly level: NoticeLevel;
  readonly count: number;
  readonly isStopStanding: boolean;

  // the origin that the client is served from
  readonly clientURL: string;
}

// The digest is the client's page of waiting items, which a notice links whatever it counts.
const digestPath = '/proposals';

export function buildNotice(facts: NoticeFacts): PushNotice {
  return {
    level: facts.level,
    count: facts.count,
    sentence: pickSentence(facts.count, facts.isStopStanding),
    link: new URL(digestPath, facts.clientURL).href,
  };
}
