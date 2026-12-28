import type { ProviderProfile } from '@heynixie/model-provider';
import {
  parseProviderProfile,
  pickAddressOwner,
  pickListedAddress,
  pickPlainHTTPIssue,
  pickProviderID,
} from '@heynixie/model-provider';
import type { FirstModel } from '@heynixie/models';
import { isOneOf } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import type { NixieEnvSettings } from '../types.ts';
import { listShippedProviders } from './list-shipped-providers.ts';
import { pickHomeModels } from './pick-home-models.ts';
import type { ListedHomeModel } from './pick-home-models.ts';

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

  // the model servers that the settings list, beside home
  readonly homeModels: readonly ListedHomeModel[];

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

  // the sandbox image of the computer, pinned by its digest; null gives nixie no computer
  readonly computerImage: string | null;

  // the sandbox image that draws previews of a screen and unpacks a widget's packages, pinned by its
  // digest; null draws none and takes none
  readonly renderImage: string | null;
}

export type PickedModelSettings =
  | { readonly kind: 'none' }
  | { readonly kind: 'invalid'; readonly issue: string }
  | { readonly kind: 'set'; readonly settings: NixieModelSettings };

const SANDBOX_REQUIRED = ['NIXIE_IMPD_URL', 'NIXIE_IMPD_TOKEN_PATH', 'NIXIE_MODEL_IMAGE'] as const;
const REQUIRED = ['NIXIE_MODEL', 'NIXIE_MODEL_EFFORT', ...SANDBOX_REQUIRED] as const;

// What nixie holds itself about each provider that it knows.
const HOME_REQUIRED = ['NIXIE_MODEL_BASE_URL', 'NIXIE_MODEL_CONTEXT_WINDOW'] as const;

// One of these with no address may mean a server of the user's own, whose key a known provider must
// not get.
const HOME_ONLY = [
  'NIXIE_MODEL_CONTEXT_WINDOW',
  'NIXIE_MODEL_WITHIN',
  'NIXIE_MODEL_SEES_PICTURES',
] as const;

// The model's settings from the parsed environment. The sandbox settings let nixie run a model that
// the user chooses, and NIXIE_MODEL_API sets up a first one with every setting it needs. A refusal
// names the setting and never repeats a value.
export function pickModelSettings(settings: NixieEnvSettings): PickedModelSettings {
  const api = settings.NIXIE_MODEL_API;
  const codeImage = settings.NIXIE_CODE_IMAGE ?? null;
  const renderImage = settings.NIXIE_RENDER_IMAGE ?? null;
  const picked = pickHomeModels(settings);

  if (picked.kind === 'invalid') {
    return picked;
  }

  const homeModels = picked.models;

  const sandbox = {
    impdURL: String(settings.NIXIE_IMPD_URL),
    impdTokenPath: String(settings.NIXIE_IMPD_TOKEN_PATH),
    image: String(settings.NIXIE_MODEL_IMAGE),
    codeImage,
    computerImage: settings.NIXIE_COMPUTER_IMAGE ?? null,
    renderImage,
  };

  if (api === undefined) {
    const unset = SANDBOX_REQUIRED.filter((name) => settings[name] === undefined);

    const hasHost =
      settings.NIXIE_IMPD_URL !== undefined || settings.NIXIE_IMPD_TOKEN_PATH !== undefined;

    // A release's image names every sandbox image itself, so an image alone asks for no model.
    if (!hasHost) {
      return { kind: 'none' };
    }

    return unset.length === 0
      ? {
          kind: 'set',
          settings: { choice: null, home: null, homeModels, keyPath: null, ...sandbox },
        }
      : {
          kind: 'invalid',
          issue: `a sandbox host needs all of ${SANDBOX_REQUIRED.join(', ')}, so set ${unset.join(', ')} too`,
        };
  }

  if (settings.NIXIE_MODEL_CREDENTIAL === 'chatgpt_plan') {
    return {
      kind: 'invalid',
      issue:
        'NIXIE_MODEL_CREDENTIAL cannot configure a ChatGPT plan. Unset NIXIE_MODEL_API and press "Connect" beside "ChatGPT plan" on the "Models" page to sign in.',
    };
  }

  const missing = REQUIRED.filter((name) => settings[name] === undefined);

  if (missing.length > 0) {
    return { kind: 'invalid', issue: `NIXIE_MODEL_API is set, so set ${missing.join(', ')} too` };
  }

  const model = settings.NIXIE_MODEL;

  invariant(model !== undefined, 'the missing settings left out the model');

  const contextWindow = settings.NIXIE_MODEL_CONTEXT_WINDOW;
  const within = settings.NIXIE_MODEL_WITHIN;

  const listedAddress = pickListedAddress({
    api,
    model,
    credential: settings.NIXIE_MODEL_CREDENTIAL,
  });

  const named = collectNamedHomes(homeModels, settings);
  const hasAddress = settings.NIXIE_MODEL_BASE_URL !== undefined;

  // A known provider may take either API, so a listed server counts beside it whatever its API.
  const isKnownToo =
    listedAddress !== null && homeModels.some((home) => home.profile.model === model);

  // The key of one server would go to another.
  if (!hasAddress && (named.length > 1 || isKnownToo)) {
    return {
      kind: 'invalid',
      issue:
        'more than one server has the model that NIXIE_MODEL names, one of them in NIXIE_HOME_MODELS, so set NIXIE_MODEL_BASE_URL to the address of the one to use',
    };
  }

  if (named.length > 1) {
    return {
      kind: 'invalid',
      issue:
        'NIXIE_HOME_MODELS lists the server and model that NIXIE_MODEL names more than once, so leave only one of them',
    };
  }

  const [listedHome] = named;

  if (listedHome !== undefined) {
    return pickFromListedHome(listedHome, settings, { homeModels, ...sandbox });
  }

  const baseURL = settings.NIXIE_MODEL_BASE_URL ?? listedAddress;

  if (baseURL === null) {
    const unset = HOME_REQUIRED.filter((name) => settings[name] === undefined);

    return {
      kind: 'invalid',
      issue: `no provider that nixie knows lists NIXIE_MODEL for NIXIE_MODEL_API and NIXIE_MODEL_CREDENTIAL, so correct them, or set ${unset.join(' and ')} for a model server of your own`,
    };
  }

  const parsed = parseProviderProfile({
    api,
    model,
    baseURL,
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

  const listed =
    listedAddress === null ? null : pickProviderID({ ...profile, baseURL: listedAddress });

  const unwanted = [
    'NIXIE_MODEL_BASE_URL',
    ...HOME_ONLY.filter((name) => settings[name] !== undefined),
  ].join(', ');

  const wayBack =
    listed === null
      ? ''
      : `, or unset ${unwanted} to use ${listed}, with its key in NIXIE_MODEL_KEY_PATH`;

  const isListedThere =
    listedAddress !== null && new URL(listedAddress).origin === new URL(profile.baseURL).origin;

  const owner = provider === 'home' ? pickAddressOwner(profile.baseURL) : provider;

  // The key of one provider would go to another.
  if (owner !== null && !isListedThere) {
    return {
      kind: 'invalid',
      issue: `NIXIE_MODEL_BASE_URL is the address of ${owner}, which doesn't list NIXIE_MODEL for NIXIE_MODEL_API and NIXIE_MODEL_CREDENTIAL, so correct them${wayBack}`,
    };
  }

  // A server refuses a request that holds a picture its model can't see, so nixie sends none unasked.
  const seen = settings.NIXIE_MODEL_SEES_PICTURES === 'yes' ? {} : { pictures: null };

  if (provider !== 'home' && keyPath === null) {
    return { kind: 'invalid', issue: `${provider} takes a key, so set NIXIE_MODEL_KEY_PATH too` };
  }

  const homeOnly = HOME_ONLY.find((name) => settings[name] !== undefined);

  if (provider !== 'home' && homeOnly !== undefined) {
    return {
      kind: 'invalid',
      issue: `${homeOnly} is for a model server of your own, so unset it to use ${provider}, or set NIXIE_MODEL_BASE_URL to the address of your server`,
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

  const choice = { provider, model: profile.model, effort: profile.effort };

  if (provider !== 'home') {
    const offered = listShippedProviders()
      .find((candidate) => candidate.id === provider)
      ?.models.find((candidate) => candidate.id === profile.model);

    if (offered !== undefined && !offered.efforts.includes(profile.effort)) {
      return {
        kind: 'invalid',
        issue: `${profile.model} does not support ${profile.effort}, so set NIXIE_MODEL_EFFORT to ${offered.efforts.join(' or ')}`,
      };
    }

    return { kind: 'set', settings: { choice, home: null, homeModels, keyPath, ...sandbox } };
  }

  if (owner !== null) {
    return {
      kind: 'invalid',
      issue: `NIXIE_MODEL_BASE_URL has the wrong API path for ${listed}, so set it to the address of your own server${wayBack}`,
    };
  }

  // Without this, a mistyped address of a known provider would get its key.
  if (contextWindow === undefined) {
    return {
      kind: 'invalid',
      issue: `NIXIE_MODEL_BASE_URL gives the address of no provider that nixie knows, so set NIXIE_MODEL_CONTEXT_WINDOW too for a model server of your own${wayBack}`,
    };
  }

  const home = { profile, contextWindow, ...(within === undefined ? {} : { within }), ...seen };

  return { kind: 'set', settings: { choice, home, homeModels, keyPath, ...sandbox } };
}

// The listed servers that NIXIE_MODEL may name: by its API and model, and by its address when one is
// set.
function collectNamedHomes(
  homeModels: readonly ListedHomeModel[],
  settings: NixieEnvSettings,
): readonly ListedHomeModel[] {
  const baseURL = settings.NIXIE_MODEL_BASE_URL;

  return homeModels.filter(
    (home) =>
      home.profile.api === settings.NIXIE_MODEL_API &&
      home.profile.model === settings.NIXIE_MODEL &&
      (baseURL === undefined || toPlainAddress(home.profile.baseURL) === toPlainAddress(baseURL)),
  );
}

// One spelling for every way to write the same address.
function toPlainAddress(baseURL: string): string {
  return (URL.parse(baseURL)?.href ?? baseURL).replace(/\/+$/u, '');
}

const LISTED_ALREADY = ['NIXIE_MODEL_CREDENTIAL', 'NIXIE_MODEL_KEY_PATH', ...HOME_ONLY] as const;
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;

function pickFromListedHome(
  home: ListedHomeModel,
  settings: NixieEnvSettings,
  rest: Omit<NixieModelSettings, 'choice' | 'home' | 'keyPath'>,
): PickedModelSettings {
  const unwanted = LISTED_ALREADY.find((name) => settings[name] !== undefined);

  if (unwanted !== undefined) {
    const advice = unwanted === 'NIXIE_MODEL_CREDENTIAL' ? '' : ' and set it there';

    return {
      kind: 'invalid',
      issue: `NIXIE_HOME_MODELS lists the server that NIXIE_MODEL names, so unset ${unwanted}${advice}`,
    };
  }

  const effort = settings.NIXIE_MODEL_EFFORT;

  if (effort === undefined || !isOneOf(effort, EFFORTS)) {
    return {
      kind: 'invalid',
      issue: 'set NIXIE_MODEL_EFFORT to low, medium, high, xhigh or max',
    };
  }

  return {
    kind: 'set',
    settings: {
      choice: { provider: home.id, model: home.profile.model, effort },
      home: null,
      keyPath: null,
      ...rest,
    },
  };
}
