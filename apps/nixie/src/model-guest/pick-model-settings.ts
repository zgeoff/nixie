import type { ProviderProfile } from '@heynixie/model-provider';
import { parseProviderProfile, pickPlainHTTPIssue, pickProviderID } from '@heynixie/model-provider';
import type { FirstModel } from '@heynixie/models';
import invariant from 'tiny-invariant';
import type { NixieEnvSettings } from '../types.ts';

interface HomeModel {
  readonly profile: ProviderProfile;
  readonly contextWindow: number;

  // the private range its name resolves in; a private address needs none
  readonly within?: string;

  // null for a model that sees no picture, and left out for one that does
  readonly pictures?: null;
}

export interface NixieModelSettings {
  // what every role runs on until the user chooses, or null when each waits for a choice
  readonly choice: FirstModel['choice'] | null;

  // the model at home, or null when the settings name a provider that nixie ships with
  readonly home: HomeModel | null;

  // the file holding the provider's key, or null for a model at home that takes none
  readonly keyPath: string | null;
  readonly impdURL: string;

  // the file holding impd's token
  readonly impdTokenPath: string;

  // the sandbox image the guests run in, pinned by its digest, with Bun on its PATH
  readonly image: string;

  // the sandbox image the model's code runs in, pinned by its digest; null offers the model no code
  // tools
  readonly codeImage: string | null;
}

export type PickedModelSettings =
  | { readonly kind: 'none' }
  | { readonly kind: 'invalid'; readonly issue: string }
  | { readonly kind: 'set'; readonly settings: NixieModelSettings };

const SANDBOX_REQUIRED = ['NIXIE_IMPD_URL', 'NIXIE_IMPD_TOKEN_PATH', 'NIXIE_MODEL_IMAGE'] as const;

const REQUIRED = [
  'NIXIE_MODEL',
  'NIXIE_MODEL_BASE_URL',
  'NIXIE_MODEL_EFFORT',
  'NIXIE_MODEL_CONTEXT_WINDOW',
  ...SANDBOX_REQUIRED,
] as const;

// The model's settings from the parsed environment. The sandbox settings let nixie run a model that
// the user chooses. NIXIE_MODEL_API sets up a first one, and every setting it needs must then be set. A refusal names the setting and never repeats a value.
export function pickModelSettings(settings: NixieEnvSettings): PickedModelSettings {
  const api = settings.NIXIE_MODEL_API;
  const codeImage = settings.NIXIE_CODE_IMAGE ?? null;

  const sandbox = {
    impdURL: String(settings.NIXIE_IMPD_URL),
    impdTokenPath: String(settings.NIXIE_IMPD_TOKEN_PATH),
    image: String(settings.NIXIE_MODEL_IMAGE),
    codeImage,
  };

  if (api === undefined) {
    const canRun = SANDBOX_REQUIRED.every((name) => settings[name] !== undefined);

    if (canRun) {
      return { kind: 'set', settings: { choice: null, home: null, keyPath: null, ...sandbox } };
    }

    return codeImage === null
      ? { kind: 'none' }
      : {
          kind: 'invalid',
          issue: `NIXIE_CODE_IMAGE runs the model's code, so set ${SANDBOX_REQUIRED.join(', ')} too, or unset NIXIE_CODE_IMAGE`,
        };
  }

  const missing = REQUIRED.filter((name) => settings[name] === undefined);

  if (missing.length > 0) {
    return { kind: 'invalid', issue: `NIXIE_MODEL_API is set, so set ${missing.join(', ')} too` };
  }

  const contextWindow = settings.NIXIE_MODEL_CONTEXT_WINDOW;

  invariant(contextWindow !== undefined, 'the missing settings left out the context window');

  const within = settings.NIXIE_MODEL_WITHIN;

  const parsed = parseProviderProfile({
    api,
    model: settings.NIXIE_MODEL,
    baseURL: settings.NIXIE_MODEL_BASE_URL,
    effort: settings.NIXIE_MODEL_EFFORT,
    credential: settings.NIXIE_MODEL_CREDENTIAL,
    within,
  });

  if (parsed.kind === 'invalid') {
    return {
      kind: 'invalid',
      issue: `${parsed.issue}; api, model, baseURL, effort, credential and within are NIXIE_MODEL_API, NIXIE_MODEL, NIXIE_MODEL_BASE_URL, NIXIE_MODEL_EFFORT, NIXIE_MODEL_CREDENTIAL and NIXIE_MODEL_WITHIN`,
    };
  }

  const profile = parsed.profile;
  const provider = pickProviderID(profile);
  const keyPath = settings.NIXIE_MODEL_KEY_PATH ?? null;

  // A server refuses a request that holds a picture its model can't see, so nixie sends none unasked.
  const seen = settings.NIXIE_MODEL_SEES_PICTURES === 'yes' ? {} : { pictures: null };

  if (provider !== 'home' && keyPath === null) {
    return { kind: 'invalid', issue: `${provider} takes a key, so set NIXIE_MODEL_KEY_PATH too` };
  }

  if (provider !== 'home' && within !== undefined) {
    return {
      kind: 'invalid',
      issue: `NIXIE_MODEL_WITHIN is for a model server of your own, so unset it to use ${provider}`,
    };
  }

  const origin = new URL(profile.baseURL).origin;

  if (within !== undefined && settings.NIXIE_LOCAL_ORIGINS?.includes(origin) === true) {
    return {
      kind: 'invalid',
      issue:
        'NIXIE_LOCAL_ORIGINS says that your model server runs on this machine, and NIXIE_MODEL_WITHIN that it runs on another one, so unset one of them',
    };
  }

  const issue =
    within === undefined
      ? null
      : pickPlainHTTPIssue({ baseURL: profile.baseURL, within, hasKey: keyPath !== null });

  if (issue !== null) {
    return { kind: 'invalid', issue: `${issue}; within is NIXIE_MODEL_WITHIN` };
  }

  const home = { profile, contextWindow, ...(within === undefined ? {} : { within }), ...seen };

  return {
    kind: 'set',
    settings: {
      choice: { provider, model: profile.model, effort: profile.effort },
      home: provider === 'home' ? home : null,
      keyPath,
      ...sandbox,
    },
  };
}
