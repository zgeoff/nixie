import type { JsonObject } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { VERSIONS_CLEAR_KEY } from '../constants.ts';
import type { ChangeDraft } from './types.ts';

// The feature's clear fields with the helpers' own facts beside them, under a key the feature may
// not use.
export function buildVersionsClear(draft: ChangeDraft): JsonObject {
  invariant(
    !(VERSIONS_CLEAR_KEY in draft.clear),
    `a feature's clear fields may not use the key ${VERSIONS_CLEAR_KEY}`,
  );

  return {
    ...draft.clear,
    [VERSIONS_CLEAR_KEY]: {
      change: draft.change,
      version: draft.version,
      ...(draft.flag === null ? {} : { flag: draft.flag.name, on: draft.flag.on }),
      ...(draft.flags === undefined || draft.flags.length === 0 ? {} : { flags: [...draft.flags] }),
      ...(draft.undoes === null ? {} : { undoes: draft.undoes }),
    },
  };
}
