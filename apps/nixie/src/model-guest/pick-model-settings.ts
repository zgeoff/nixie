import type { ProviderProfile } from '@heynixie/model-provider';
import { parseProviderProfile } from '@heynixie/model-provider';
import { INVALID_SETTING } from '../config/constants.ts';
import type { NixieEnvSettings } from '../types.ts';

export interface NixieModelSettings {
  readonly profile: ProviderProfile;
  readonly contextWindow: number;

  // the file holding the provider's key, read at each request
  readonly keyPath: string;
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

const REQUIRED = [
  'NIXIE_MODEL',
  'NIXIE_MODEL_BASE_URL',
  'NIXIE_MODEL_EFFORT',
  'NIXIE_MODEL_KEY_PATH',
  'NIXIE_MODEL_CONTEXT_WINDOW',
  'NIXIE_IMPD_URL',
  'NIXIE_IMPD_TOKEN_PATH',
  'NIXIE_MODEL_IMAGE',
] as const;

// The model's settings from the parsed environment. NIXIE_MODEL_API turns the model on, and every
// other setting it needs must then be set. A refusal names the setting and never repeats a value.
export function pickModelSettings(settings: NixieEnvSettings): PickedModelSettings {
  const api = settings.NIXIE_MODEL_API;
  const codeImage = settings.NIXIE_CODE_IMAGE ?? null;

  if (api === undefined) {
    return codeImage === null
      ? { kind: 'none' }
      : {
          kind: 'invalid',
          issue:
            "NIXIE_CODE_IMAGE runs the model's code, so set NIXIE_MODEL_API and the model's settings too, or unset NIXIE_CODE_IMAGE",
        };
  }

  const missing = REQUIRED.filter((name) => settings[name] === undefined);

  if (missing.length > 0) {
    return { kind: 'invalid', issue: `NIXIE_MODEL_API is set, so set ${missing.join(', ')} too` };
  }

  const contextWindow = settings.NIXIE_MODEL_CONTEXT_WINDOW;

  if (contextWindow === undefined || contextWindow === INVALID_SETTING) {
    return {
      kind: 'invalid',
      issue: "set NIXIE_MODEL_CONTEXT_WINDOW to the model's context window in tokens",
    };
  }

  const parsed = parseProviderProfile({
    api,
    model: settings.NIXIE_MODEL,
    baseURL: settings.NIXIE_MODEL_BASE_URL,
    effort: settings.NIXIE_MODEL_EFFORT,
    credential: settings.NIXIE_MODEL_CREDENTIAL,
  });

  if (parsed.kind === 'invalid') {
    return {
      kind: 'invalid',
      issue: `${parsed.issue}; api, model, baseURL, effort and credential are NIXIE_MODEL_API, NIXIE_MODEL, NIXIE_MODEL_BASE_URL, NIXIE_MODEL_EFFORT and NIXIE_MODEL_CREDENTIAL`,
    };
  }

  return {
    kind: 'set',
    settings: {
      profile: parsed.profile,
      contextWindow,
      keyPath: String(settings.NIXIE_MODEL_KEY_PATH),
      impdURL: String(settings.NIXIE_IMPD_URL),
      impdTokenPath: String(settings.NIXIE_IMPD_TOKEN_PATH),
      image: String(settings.NIXIE_MODEL_IMAGE),
      codeImage,
    },
  };
}
