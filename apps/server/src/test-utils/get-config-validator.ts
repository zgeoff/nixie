import { Validator } from '@cfworker/json-schema';
import type { ValidationResult } from '@cfworker/json-schema';
import { findSchemaFault } from '@heynixie/tools/definition';
import { buildConfigJSONSchema } from '../config/build-config-json-schema';

export type ConfigValidator = (config: unknown) => ValidationResult;

const built: { validator: ConfigValidator | null } = { validator: null };

// The config schema is large, so a process builds its validator once and every test reuses it.
export function getConfigValidator(): ConfigValidator {
  built.validator ??= buildConfigValidator();

  return built.validator;
}

// A keyword that nothing reads lets every config through, so a schema that holds one fails the
// build of the validator.
function buildConfigValidator(): ConfigValidator {
  const schema = buildConfigJSONSchema();
  const fault = findSchemaFault(schema);

  if (fault !== null) {
    throw new Error(`The config schema holds ${fault}`);
  }

  const validator = new Validator(schema, '2020-12', false);

  return (config) => validator.validate(config);
}
