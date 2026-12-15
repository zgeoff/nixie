import type { AnyPartDeclaration } from '../types';
import { checkPartDependencies } from './check-part-dependencies';
import { PartCycleError } from './part-cycle-error';

// The order that the parts start in: each part after the parts it needs, and otherwise in declared
// order
export function planPartOrder<Values>(
  declarations: readonly AnyPartDeclaration<Values>[],
  leftOut: ReadonlySet<keyof Values>,
): readonly AnyPartDeclaration<Values>[] {
  checkPartDependencies(declarations, leftOut);

  const order: AnyPartDeclaration<Values>[] = [];
  const pending = [...declarations];

  while (pending.length > 0) {
    order.push(...pending.splice(pickNextPart(pending, order, leftOut), 1));
  }

  return order;
}

function pickNextPart<Values>(
  pending: readonly AnyPartDeclaration<Values>[],
  order: readonly AnyPartDeclaration<Values>[],
  leftOut: ReadonlySet<keyof Values>,
): number {
  const placed = new Set(order.map((declaration) => declaration.name));

  const next = pending.findIndex(
    (declaration) =>
      declaration.needs.every((name) => placed.has(name)) &&
      (declaration.needsIfEnabled ?? []).every((name) => leftOut.has(name) || placed.has(name)),
  );

  if (next === -1) {
    throw new PartCycleError(pending.map((declaration) => String(declaration.name)));
  }

  return next;
}
