import { field } from '@heynixie/kernel';
import { ACTION_TYPE, MESSAGE_TYPE } from '../constants.ts';
import type { MomentOptions } from '../types.ts';

export function buildEdgeRef(reference: MomentOptions['messageReference']) {
  const types: Parameters<typeof field.subject>[0] =
    reference === undefined
      ? [MESSAGE_TYPE, ACTION_TYPE]
      : [MESSAGE_TYPE, ACTION_TYPE, reference.type];

  return field.subject(types);
}
