import type { NoticeLevel, PushNotice } from '../types';
import { pickSentence } from './pick-sentence';

export interface NoticeFacts {
  readonly level: NoticeLevel;
  readonly count: number;
  readonly isStopStanding: boolean;

  readonly clientURL: string;
}

const digestPath = '/proposals';

export function buildNotice(facts: NoticeFacts): PushNotice {
  return {
    level: facts.level,
    count: facts.count,
    sentence: pickSentence(facts.count, facts.isStopStanding),
    link: new URL(digestPath, facts.clientURL).href,
  };
}
