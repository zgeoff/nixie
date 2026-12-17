import type { ProviderProfile } from '@heynixie/model-provider';
import { parseProviderProfile } from '@heynixie/model-provider';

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

type Env = Readonly<Record<string, string | undefined>>;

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

// Reads the model's settings from the operator's environment. NIXIE_MODEL_API turns the model on,
// and every other setting it needs must then be set. A refusal names the setting and never repeats
// a value. An empty value means unset, as in v1.
export function pickModelSettings(env: Env): PickedModelSettings {
  const setting = (name: string) => (env[name] === '' ? undefined : env[name]);
  const api = setting('NIXIE_MODEL_API');
  const codeImage = setting('NIXIE_CODE_IMAGE') ?? null;

  if (api === undefined) {
    return codeImage === null
      ? { kind: 'none' }
      : {
          kind: 'invalid',
          issue:
            "NIXIE_CODE_IMAGE runs the model's code, so set NIXIE_MODEL_API and the model's settings too, or unset NIXIE_CODE_IMAGE",
        };
  }

  const missing = REQUIRED.filter((name) => setting(name) === undefined);

  if (missing.length > 0) {
    return { kind: 'invalid', issue: `NIXIE_MODEL_API is set, so set ${missing.join(', ')} too` };
  }

  const contextWindow = Number(setting('NIXIE_MODEL_CONTEXT_WINDOW'));

  if (!Number.isSafeInteger(contextWindow) || contextWindow <= 0) {
    return {
      kind: 'invalid',
      issue: "set NIXIE_MODEL_CONTEXT_WINDOW to the model's context window in tokens",
    };
  }

  const parsed = parseProviderProfile({
    api,
    model: setting('NIXIE_MODEL'),
    baseURL: setting('NIXIE_MODEL_BASE_URL'),
    effort: setting('NIXIE_MODEL_EFFORT'),
    credential: setting('NIXIE_MODEL_CREDENTIAL'),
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
      keyPath: String(setting('NIXIE_MODEL_KEY_PATH')),
      impdURL: String(setting('NIXIE_IMPD_URL')),
      impdTokenPath: String(setting('NIXIE_IMPD_TOKEN_PATH')),
      image: String(setting('NIXIE_MODEL_IMAGE')),
      codeImage,
    },
  };
}
