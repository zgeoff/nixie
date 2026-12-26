import { MODEL_GUEST_ENVIRONMENT } from '../protocol/constants.ts';

// The variables the guest keeps from the environment it started with, and its own marker.
export function pickGuestEnvironment(
  env: Readonly<Record<string, string | undefined>>,
): Record<string, string> {
  const marker = MODEL_GUEST_ENVIRONMENT.marker;
  const kept: Record<string, string> = { [marker.name]: marker.value };

  for (const name of MODEL_GUEST_ENVIRONMENT.variableNames) {
    const value = env[name];

    if (value !== undefined) {
      kept[name] = value;
    }
  }

  return kept;
}
