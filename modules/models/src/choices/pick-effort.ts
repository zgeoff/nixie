import type { ModelChoice } from '@heynixie/agent';
import type { OfferedModel } from '../types.ts';

// The effort that a choice runs at. When the model takes the one it names no more, the usual one
// stands in.
export function pickEffort(
  choice: ModelChoice,
  model: Pick<OfferedModel, 'efforts'> | undefined,
): string {
  return model === undefined || model.efforts.includes(choice.effort)
    ? choice.effort
    : (model.efforts[0] ?? choice.effort);
}
