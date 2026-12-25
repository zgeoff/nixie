import type { ModelChoice } from '@heynixie/agent';
import type { OfferedModel } from '../types.ts';

// The effort that a choice runs at. The user can take the one it names out of their own entry for the
// model, and the usual one then stands in.
export function pickEffort(
  choice: ModelChoice,
  model: Pick<OfferedModel, 'efforts'> | undefined,
): string {
  return model === undefined || model.efforts.includes(choice.effort)
    ? choice.effort
    : (model.efforts[0] ?? choice.effort);
}
