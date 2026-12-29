import type { NixieEnvSettings } from '../types.ts';

// What nixie opens the sandboxes of its models with. The user connects each model on the Models page.
export interface NixieModelSettings {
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

const REQUIRED = ['NIXIE_IMPD_URL', 'NIXIE_IMPD_TOKEN_PATH', 'NIXIE_MODEL_IMAGE'] as const;

// The sandbox settings from the parsed environment, which let nixie run a model that the user
// chooses. A refusal names the setting and never repeats a value.
export function pickModelSettings(settings: NixieEnvSettings): PickedModelSettings {
  const impdURL = settings.NIXIE_IMPD_URL;
  const impdTokenPath = settings.NIXIE_IMPD_TOKEN_PATH;
  const image = settings.NIXIE_MODEL_IMAGE;

  // A release's image names every sandbox image itself, so an image alone asks for no model.
  if (impdURL === undefined && impdTokenPath === undefined) {
    return { kind: 'none' };
  }

  if (impdURL === undefined || impdTokenPath === undefined || image === undefined) {
    const unset = REQUIRED.filter((name) => settings[name] === undefined);

    return {
      kind: 'invalid',
      issue: `a sandbox host needs all of ${REQUIRED.join(', ')}, so set ${unset.join(', ')} too`,
    };
  }

  return {
    kind: 'set',
    settings: {
      impdURL,
      impdTokenPath,
      image,
      codeImage: settings.NIXIE_CODE_IMAGE ?? null,
      computerImage: settings.NIXIE_COMPUTER_IMAGE ?? null,
      renderImage: settings.NIXIE_RENDER_IMAGE ?? null,
    },
  };
}
