import type { Migration } from '../core-tier/types.ts';
import type { KitBinding, Scope, SubjectDecls } from '../types.ts';

export const kitKey: unique symbol = Symbol('nixie.kit');

export interface KitHandle<S extends Scope = Scope> {
  readonly name: S['name'];
  readonly subjects: SubjectDecls;
  readonly migrations: readonly Migration[];

  // Returns the release, which the host calls when it stops.
  readonly bind: (binding: KitBinding<S>) => () => void;
}
