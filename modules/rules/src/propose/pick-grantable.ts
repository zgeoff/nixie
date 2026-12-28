import type { GrantedOperation } from './build-grant-probe.ts';
import type { GrantChangeInput } from './collect-grant-changes.ts';

export function pickGrantable(
  consent: GrantChangeInput['consent'],
  hasPlaces: boolean,
  operation: GrantedOperation,
): GrantedOperation | null {
  const left: readonly string[] = hasPlaces
    ? consent.alwaysAsk
    : [...consent.alwaysAsk, ...consent.neverStanding];

  if (left.includes(operation.operation)) {
    return null;
  }

  const effects = operation.effects.filter((effect) => !left.includes(effect));

  return effects.length === 0 && operation.effects.length > 0 ? null : { ...operation, effects };
}
