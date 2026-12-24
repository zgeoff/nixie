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
    .with({ kind: 'no-room' }, (refused) => {
      if (refused.resetsOn === null) {
        return "Drawing has stopped, and a new day won't start it again. The Spending page says why and what to do.";
      }

      const used =
        refused.period === 'day' ? "today's allowance" : `its allowance for the ${refused.period}`;

      return `Drawing has used ${used}. It works again on ${refused.resetsOn}.`;
    })
    .with({ kind: 'provider-refused' }, () => 'The provider refused to draw it.')
    .with({ kind: 'failed' }, () => 'The draw failed, and the provider may still charge for it.')
    .exhaustive();
}
