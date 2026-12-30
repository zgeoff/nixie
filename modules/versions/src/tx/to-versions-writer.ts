import { KIND_SUFFIXES } from '../constants.ts';
import type { TableShape, VersionsScope, VersionsWriteTx } from '../types.ts';
import { buildVersionsClear } from './build-versions-clear.ts';
import { toVersionsReader } from './to-versions-reader.ts';
import type { VersionsWriter } from './types.ts';

export interface WriterSpec<Owner extends string, Type extends string> {
  readonly owner: Owner;
  readonly type: Type;
}

// Every change is one event of the feature's own, about its own subject, with the helpers' facts
// in clear fields beside the feature's.
export function toVersionsWriter<
  Owner extends string,
  Type extends string,
  Tables extends TableShape<Tables>,
>(
  tx: VersionsWriteTx<VersionsScope<Owner, Type, Tables>>,
  spec: WriterSpec<Owner, Type>,
): VersionsWriter {
  const subjectType: `${Owner}.${Type}` = `${spec.owner}.${spec.type}`;

  return {
    ...toVersionsReader(tx),
    appendChange: (draft) => {
      const kind: `${Owner}.${string}` = `${spec.owner}.${spec.type}-${KIND_SUFFIXES[draft.change]}`;

      return tx.append({
        kind,
        subject:
          draft.itemID === null
            ? tx.newSubject(subjectType)
            : { type: subjectType, id: draft.itemID },
        clear: buildVersionsClear(draft),
        payload: draft.body === null ? {} : { body: draft.body },
      });
    },
  };
}
