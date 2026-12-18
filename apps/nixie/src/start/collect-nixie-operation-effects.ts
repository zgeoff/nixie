import { listOperations } from '@heynixie/kernel';
import { buildIdleNixie } from './build-idle-nixie.ts';

// What each operation of the distribution may do, by its name, read without starting a host. The
// one-time import checks v1 rules against them before it stages anything.
export function collectNixieOperationEffects(): ReadonlyMap<string, readonly string[]> {
  const built = buildIdleNixie();

  return new Map(
    listOperations(built.features, built.services).map((operation) => [
      operation.name,
      operation.effects,
    ]),
  );
}
