import { isRecord } from '@zgeoff/std';
import { findListedModel } from '../find-listed-model.ts';
import { pickProfileChoice } from '../pick-profile-choice.ts';
import type { ModelChange } from '../types.ts';
import { hasOnePrice } from './has-one-price.ts';
import { pickOwnModel } from './pick-own-model.ts';
import { renderProfilePrices } from './render-profile-prices.ts';

type V1Profile = Readonly<Record<string, unknown>>;

interface OwnModel {
  readonly provider: string;
  readonly id: string;
  readonly what: string;
  readonly profiles: readonly [V1Profile, ...V1Profile[]];

  // What each of those profiles asked, as the report says it.
  readonly prices: readonly string[];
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
        prices: [...(known?.prices ?? []), renderProfilePrices(profileID, profile)],
      });
    }
  }

  return [...own.values()].map((model) => buildSetModel(model));
}

function buildSetModel(model: OwnModel): ModelChange {
  const detail = pickPriceNote(model);
  const what = model.what.replace(/model$/u, 'prices');

  return {
    what: model.what,
    operation: 'models.set-model',
    input: { provider: model.provider, id: model.id, model: pickOwnModel(model.profiles) },
    provider: model.provider,
    ...(detail === null ? {} : { note: { what, detail } }),
  };
}

const SET_ONE = 'Set one in the app, because until then no task with a dollar limit runs on it';

function pickPriceNote(model: OwnModel): string | null {
  if (!hasOnePrice(model.profiles)) {
    return `v1's profiles of ${model.id} don't share one price, and v2 keeps one for a model. For a million tokens, v1 had ${model.prices.join('; ')}. ${SET_ONE}`;
  }

  return model.profiles.some((profile) => isRecord(profile['prices']))
    ? null
    : `v1's config had no price for this model. ${SET_ONE}`;
}
