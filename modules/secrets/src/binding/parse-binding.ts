import type { Binding } from '../types.ts';
import { bindingSchema } from './binding-schema.ts';

// Throws for a binding that names no site, a site that isn't https or wss, or one that could reach
// more than its owner meant.
export function parseBinding(value: unknown): Binding {
  return bindingSchema.parse(value);
}
