import type { AnyPartDeclaration } from '../types';
import { MissingPartError } from './missing-part-error';
import { PartCycleError } from './part-cycle-error';

// The order that the parts start in: each part after the parts it needs, and otherwise in declared
// order
export function planPartOrder<Values>(
  declarations: readonly AnyPartDeclaration<Values>[],
  leftOut: ReadonlySet<keyof Values>,
): readonly AnyPartDeclaration<Values>[] {
  const named = new Set(declarations.map((declaration) => declaration.name));

  for (const declaration of declarations) {
    for (const name of [
      ...declaration.needs,
      ...(declaration.needsIfEnabled ?? []),
      ...(declaration.waitsFor ?? []),
      ...(declaration.uses ?? []),
    ]) {
      if (!named.has(name) && !leftOut.has(name)) {
        throw new MissingPartError(String(declaration.name), String(name));
      }
    }
  }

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
      (declaration.waitsFor ?? []).every((name) => placed.has(name)) &&
      (declaration.needsIfEnabled ?? []).every((name) => leftOut.has(name) || placed.has(name)),
  );

  if (next === -1) {
    throw new PartCycleError(pending.map((declaration) => String(declaration.name)));
  }

  return next;
}
