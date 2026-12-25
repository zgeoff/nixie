import type { NixieEnvSettings } from '../types.ts';

// The images that this nixie runs its sandboxes from, by what each one runs, as one line of JSON. A
// script loads them onto the sandbox host with it before nixie starts.
export function formatSandboxManifest(
  settings: Pick<NixieEnvSettings, 'NIXIE_MODEL_IMAGE' | 'NIXIE_CODE_IMAGE' | 'NIXIE_RENDER_IMAGE'>,
): string {
  return JSON.stringify({
    model: settings.NIXIE_MODEL_IMAGE,
    code: settings.NIXIE_CODE_IMAGE,
    draw: settings.NIXIE_RENDER_IMAGE,
  });
}
