import { ruleObjectSchema } from './rule-body-schema';

// The field lift no longer exists, so a rule that holds it counts as holding a field this release
// does not know.
export const ruleFieldNames: ReadonlySet<string> = new Set(
  Object.keys(ruleObjectSchema.shape).filter((field) => field !== 'lift'),
);
