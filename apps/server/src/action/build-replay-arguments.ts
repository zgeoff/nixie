import type { JSONObject } from '@heynixie/log/records';
import type { EffectDeclaration } from '@heynixie/policy/rules';

// The arguments that the decision point reads again before an attempt. A tool that prices its call
// in its prepare step sets the amount that a lift checked, which the stored arguments never held,
// so the replay takes it from what the lift charged.
export function buildReplayArguments(
  args: JSONObject,
  declaration: Pick<EffectDeclaration, 'amount'> | null,
  liftAmountMicros: number | null,
): JSONObject {
  const name = declaration?.amount ?? null;

  return name === null || liftAmountMicros === null
    ? args
    : { ...args, [name]: liftAmountMicros / 1_000_000 };
}
