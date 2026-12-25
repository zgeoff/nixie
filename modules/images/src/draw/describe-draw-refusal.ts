import { match } from 'ts-pattern';
import { describeImageRefusal } from '../operations/describe-image-refusal.ts';
import type { DrawRefusal } from './constants.ts';

export function describeDrawRefusal(refusal: DrawRefusal): string {
  return match(refusal)
    .with({ kind: 'no-image' }, { kind: 'forgotten' }, (refused) => describeImageRefusal(refused))
    .with({ kind: 'no-profile' }, (refused) => `There is no image profile ${refused.profile}.`)
    .with(
      { kind: 'not-connected' },
      (refused) => `The provider of the profile ${refused.profile} isn't connected.`,
    )
    .with(
      { kind: 'takes-no-picture' },
      (refused) => `The profile ${refused.profile} draws from words alone.`,
    )
    .with({ kind: 'no-room' }, (refused) =>
      refused.resetsOn === null
        ? "nixie can't read the allowance of images.draw. The Spending page says what to do."
        : `budget reached: images.draw-${refused.period}. ${formatReset(refused.period, refused.resetsOn)}`,
    )
    .with({ kind: 'provider-refused' }, () => 'The provider refused to draw it.')
    .with({ kind: 'failed' }, () => 'The draw failed, and the provider may still charge for it.')
    .exhaustive();
}

function formatReset(period: 'day' | 'week' | 'month', resetsOn: string): string {
  return match(period)
    .with('day', () => 'Resets at midnight.')
    .with('week', () => 'Resets on Monday.')
    .with('month', () => `Resets on ${formatMonthDay(resetsOn)}.`)
    .exhaustive();
}

function formatMonthDay(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });
}
