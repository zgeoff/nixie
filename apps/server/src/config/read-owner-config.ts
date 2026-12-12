import type { OwnerConfig } from '../utils/owner-config-schema';

// A value that holds a deployment: reference is a setting of the secrets file, which readSetting
// returns, so the prompt never shows the model a reference in place of a name.
export function readOwnerConfig(
  config: OwnerConfig,
  readSetting: (reference: string) => string,
): OwnerConfig {
  return {
    name: readOwnerValue(config.name, readSetting),
  };
}

function readOwnerValue(value: string, readSetting: (reference: string) => string): string {
  return value.startsWith('deployment:') ? readSetting(value) : value;
}
