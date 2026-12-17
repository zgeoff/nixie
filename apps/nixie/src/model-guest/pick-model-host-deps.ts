import type { NixieHostDeps } from '../start/build-nixie-host-plan.ts';
import type { ModelFromSettings } from './start-model-from-settings.ts';

// The host deps a started model gives a start: its model binding, and its code runner when a code
// image is set.
export function pickModelHostDeps(
  model: Pick<ModelFromSettings, 'model' | 'code'> | null,
): Pick<NixieHostDeps, 'model' | 'code'> {
  if (model === null) {
    return {};
  }

  return { model: model.model, ...(model.code === null ? {} : { code: model.code }) };
}
