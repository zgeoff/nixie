import type { GrantedOperation } from './build-grant-probe.ts';

export function pickGrantable(
  left: readonly string[],
  operation: GrantedOperation,
): GrantedOperation | null {
  if (left.includes(operation.operation)) {
    return null;
  }

  const effects = operation.effects.filter((effect) => !left.includes(effect));

  return effects.length === 0 && operation.effects.length > 0 ? null : { ...operation, effects };
}
