import type { JSONObject } from '@heynixie/log/records';
import { z } from 'zod';
import { buildDefinitionHash } from '../task/build-definition-hash';

export interface AuthorityVersion {
  readonly definitionID: string;

  // parsed, defaults filled
  readonly form: JSONObject;

  // the exact text of each file, by its path in the definitions
  readonly files: Readonly<Record<string, string>>;
}

const stepSchema = z.looseObject({ step: z.object({ file: z.string() }).optional() });

// The hash of what a version lets its task do and tells it to do. The name, the trigger and
// whether the definition is on are left out, so a rename or a new schedule keeps the hash.
export function buildAuthorityHash(version: AuthorityVersion): string {
  const { name: _name, trigger: _trigger, enabled: _enabled, ...form } = version.form;
  const root = `tasks/${version.definitionID}`;
  const stepFile = stepSchema.parse(version.form).step?.file;

  return buildDefinitionHash({
    id: version.definitionID,
    form,
    instructions: version.files[`${root}/instructions.md`],
    step: stepFile === undefined ? undefined : version.files[`${root}/${stepFile}`],
  });
}
