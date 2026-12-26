import { isRecord } from '@zgeoff/std';
import type { SchemaNode } from '../../words/types.ts';

export interface SchemaPlace {
  // The whole schema, whose named parts a reference names.
  readonly root: SchemaNode;

  // The references followed to reach this place.
  readonly followed: ReadonlySet<string>;
}

export interface ReferredSchema {
  readonly node: SchemaNode;
  readonly place: SchemaPlace;
}

// The schema that a node stands for: the part it refers to, under the node's own description, or the
// node itself. A reference that was already followed on the way here answers null, so a schema that
// holds itself ends.
export function findReferredSchema(node: SchemaNode, place: SchemaPlace): ReferredSchema | null {
  const { $ref: ref, ...own } = node;

  if (typeof ref !== 'string') {
    return { node, place };
  }

  if (place.followed.has(ref)) {
    return null;
  }

  const inner = { root: place.root, followed: new Set([...place.followed, ref]) };

  return findReferredSchema({ ...findPart(place.root, ref), ...own }, inner);
}

const PARTS_PREFIX = '#/$defs/';

function findPart(root: SchemaNode, ref: string): SchemaNode {
  if (ref === '#') {
    return root;
  }

  const parts = isRecord(root['$defs']) ? root['$defs'] : {};
  const name = ref.startsWith(PARTS_PREFIX) ? ref.slice(PARTS_PREFIX.length) : null;
  const part = name !== null && Object.hasOwn(parts, name) ? parts[name] : undefined;

  return isRecord(part) ? part : {};
}
