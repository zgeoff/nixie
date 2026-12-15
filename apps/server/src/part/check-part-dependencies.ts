import type { AnyPartDeclaration } from '../types';
import { MissingPartError } from './missing-part-error';

export function checkPartDependencies<Values>(
  declarations: readonly AnyPartDeclaration<Values>[],
  available: ReadonlySet<keyof Values>,
): void {
  const named = new Set(declarations.map((part) => part.name));

  for (const part of declarations) {
    for (const name of part.needs) {
      if (!named.has(name) && !available.has(name)) {
        throw new MissingPartError(String(part.name), String(name));
      }
    }
  }

  for (const part of declarations) {
    for (const name of [...(part.needsIfEnabled ?? []), ...(part.uses ?? [])]) {
      if (!named.has(name) && !available.has(name)) {
        throw new MissingPartError(String(part.name), String(name));
      }
    }
  }
}
