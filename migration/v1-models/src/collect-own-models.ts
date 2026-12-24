import { isRecord } from '@zgeoff/std';
import { findListedModel } from './find-listed-model.ts';
import { pickOwnModel } from './pick-own-model.ts';
import { pickProfileChoice } from './pick-profile-choice.ts';
import type { ModelChange } from './types.ts';

type V1Profile = Readonly<Record<string, unknown>>;

interface OwnModel {
  readonly provider: string;
  readonly id: string;
  readonly what: string;
  readonly profiles: readonly [V1Profile, ...V1Profile[]];
}

// The models of v1's profiles that the shipped list lacks, each as one that the user typed in. They
// go in before any choice names them.
export function collectOwnModels(profiles: V1Profile): readonly ModelChange[] {
  const own = new Map<string, OwnModel>();

  for (const [profileID, profile] of Object.entries(profiles)) {
    const picked = pickProfileChoice(profile);
    const id = picked.kind === 'choice' ? (picked.choice['model'] ?? '') : '';

    if (
      picked.kind === 'choice' &&
      isRecord(profile) &&
      findListedModel(picked.provider, id) === null
    ) {
      const key = JSON.stringify([picked.provider, id]);
      const known = own.get(key);

      own.set(key, {
        provider: picked.provider,
        id,
        what: known?.what ?? `models.profiles.${profileID}.model`,
        profiles: known === undefined ? [profile] : [...known.profiles, profile],
      });
    }
  }

  return [...own.values()].map((model) => ({
    what: model.what,
    operation: 'models.set-model',
    input: { provider: model.provider, id: model.id, model: pickOwnModel(model.profiles) },
    provider: model.provider,
  }));
}
