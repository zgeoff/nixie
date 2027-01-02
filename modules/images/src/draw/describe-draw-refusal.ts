import { match } from 'ts-pattern';
import { describeImageRefusal } from '../operations/describe-image-refusal.ts';
import type { DrawRefusal } from './constants.ts';

// The model reads this sentence and no other part of a refusal, so a refusal that another profile could
// get past names them all.
export function describeDrawRefusal(refusal: DrawRefusal): string {
  return match(refusal)
    .with({ kind: 'no-image' }, { kind: 'forgotten' }, (refused) => describeImageRefusal(refused))
    .with(
      { kind: 'no-profile' },
      (refused) =>
        `There is no image profile ${refused.profile}. ${formatProfiles(refused.profiles)}`,
    )
    .with({ kind: 'not-connected' }, (refused) => {
      const remedy = refused.unavailable?.message ?? 'Choose an account and allow pictures for it.';

      return `The profile ${refused.profile} can’t draw yet. ${remedy} ${formatProfiles(refused.profiles)}`;
    })
    .with(
      { kind: 'takes-no-picture' },
      (refused) =>
        `The profile ${refused.profile} draws from words alone. ${formatProfiles(refused.profiles)}`,
    )
    .with(
      { kind: 'unsupported-input' },
      (refused) =>
        `The profile ${refused.profile} ${refused.reason}. ${formatProfiles(refused.profiles)}`,
    )
    .with({ kind: 'provider-refused' }, () => 'The provider refused to draw it.')
    .with({ kind: 'failed' }, () => 'The draw failed, and the provider may still charge for it.')
    .exhaustive();
}

function formatProfiles(profiles: Extract<DrawRefusal, { profiles: unknown }>['profiles']): string {
  const listed = profiles.map((profile) => {
    const facts = [
      profile.model,
      ...(profile.isDefault ? ['the default'] : []),
      ...(profile.isConnected ? [] : ['unavailable']),
    ];

    return `${profile.profile} (${facts.join(', ')})`;
  });

  return `The profiles are ${listed.join('; ')}.`;
}
