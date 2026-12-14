import { match } from 'ts-pattern';
import type { PushNotice } from '../types';

export function renderNoticeText(notice: Pick<PushNotice, 'count' | 'sentence'>): string {
  const isOne = notice.count === 1;
  const things = `${String(notice.count)} ${isOne ? 'thing' : 'things'}`;

  return match(notice.sentence)
    .with('items', () => `nixie has ${things} for you.`)
    .with('nothing', () => 'Nothing waits for you now.')
    .with(
      'stop',
      () =>
        `Model spending stopped, and every task is paused. ${things} ${isOne ? 'waits' : 'wait'} for you.`,
    )
    .with('private', () => 'Open nixie for an update.')
    .with('ring', () => 'nixie is calling')
    .exhaustive();
}
