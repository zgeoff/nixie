import {
  parseProviderProfile,
  pickAddressOwner,
  pickPlainHTTPIssue,
} from '@heynixie/model-provider';
import type { ProviderProfile } from '@heynixie/model-provider';
import type { HomeModelEntry } from '../config/parse-home-models.ts';
import type { NixieEnvSettings } from '../types.ts';
import { listShippedProviders } from './list-shipped-providers.ts';

export interface ListedHomeModel {
  readonly id: string;
  readonly name: string;
  readonly profile: ProviderProfile;
  readonly contextWindow: number;

  // the private range its name resolves in; a private address needs none
  readonly within?: string;

  // null for a model that sees no picture, and left out for one that does
  readonly pictures?: null;

  // the file holding its key, or null for one that takes none
  readonly keyPath: string | null;
}

type PickedHomeModels =
  | { readonly kind: 'picked'; readonly models: readonly ListedHomeModel[] }
  | { readonly kind: 'invalid'; readonly issue: string };

// The provider that NIXIE_MODEL_BASE_URL sets up has this ID.
const FIRST_HOME_ID = 'home';

// The model servers that NIXIE_HOME_MODELS lists. A refusal names the entry by its ID and never repeats
// another value.
export function pickHomeModels(settings: NixieEnvSettings): PickedHomeModels {
  const taken = new Set([FIRST_HOME_ID, ...listShippedProviders().map((provider) => provider.id)]);

  const models: ListedHomeModel[] = [];

  for (const entry of settings.NIXIE_HOME_MODELS ?? []) {
    const picked = taken.has(entry.id)
      ? 'takes the ID of a provider that nixie has already, so give it another'
      : pickHomeModel(entry, settings.NIXIE_LOCAL_ORIGINS ?? []);

    if (typeof picked === 'string') {
      return { kind: 'invalid', issue: `${entry.id} in NIXIE_HOME_MODELS ${picked}` };
    }

    models.push(picked);
  }

  return { kind: 'picked', models };
}

// The model, or what is wrong with its entry.
function pickHomeModel(
  entry: HomeModelEntry,
  localOrigins: readonly string[],
): ListedHomeModel | string {
  const within = entry.within;
  const keyPath = entry.key_path ?? null;

  const parsed = parseProviderProfile({
    api: entry.api,
    model: entry.model,
    baseURL: entry.base_url,
    effort: 'medium',
    within,
  });

  if (parsed.kind === 'invalid') {
    return `is refused: ${parsed.issue}; baseURL is base_url`;
  }

  const profile = parsed.profile;
  const owner = pickAddressOwner(profile.baseURL);

  // The key of one provider would go to another.
  if (owner !== null) {
    return `has the address of ${owner}, so connect that one on the Models page`;
  }

  if (within !== undefined && localOrigins.includes(new URL(profile.baseURL).origin)) {
    return 'sets within, and NIXIE_LOCAL_ORIGINS says that it runs on this machine, so take one of them out';
  }

  const issue =
    within === undefined
      ? null
      : pickPlainHTTPIssue({ baseURL: profile.baseURL, within, hasKey: keyPath !== null });

  if (issue !== null) {
    return `is refused: ${issue}`;
  }

  return {
    id: entry.id,
    name: entry.name,
    profile,
    contextWindow: entry.context_window,
    ...(within === undefined ? {} : { within }),
    ...(entry.sees_pictures ? {} : { pictures: null }),
    keyPath,
  };
}
