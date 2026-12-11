import { loopGuestEnvironment } from '@heynixie/wire/loop';

// Picks the variables the guest keeps from the environment it started with.
export function pickGuestEnvironment(
  env: Readonly<Record<string, string | undefined>>,
): Record<string, string> {
  const marker = loopGuestEnvironment.marker;
  const kept: Record<string, string> = { [marker.name]: marker.value };

  for (const name of loopGuestEnvironment.variableNames) {
    const value = env[name];

    if (value !== undefined) {
      kept[name] = value;
    }
  }

  return kept;
}
