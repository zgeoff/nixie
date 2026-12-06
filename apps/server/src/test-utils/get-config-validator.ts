import { Validator } from '@cfworker/json-schema';
import type { ValidationResult } from '@cfworker/json-schema';
import { buildConfigJSONSchema } from '../config/build-config-json-schema';

export type ConfigValidator = (config: unknown) => ValidationResult;

const built: { validator: ConfigValidator | null } = { validator: null };

// The config schema is large, so a process builds its validator once and every test reuses it.
export function getConfigValidator(): ConfigValidator {
  built.validator ??= buildConfigValidator();

  return built.validator;
}

function buildConfigValidator(): ConfigValidator {
  const validator = new Validator(buildConfigJSONSchema(), '2020-12', false);

  return (config) => validator.validate(config);
}
