import type { Schema } from '@cfworker/json-schema';

export interface FormNodes {
  readonly root: Schema;

  // Every part of the form that is an object, at any depth.
  readonly nodes: readonly Schema[];

  // Each part by its address, as `dereference` built it.
  readonly lookup: Readonly<Record<string, Schema | boolean>>;
}
