import type { JsonObject, WriteTx } from '@heynixie/kernel';
import type { ModelsScope } from '../types.ts';
import { COPY_SUBJECT_TYPE } from './constants.ts';
import type { COPY_KINDS } from './constants.ts';

interface CopyEvent {
  readonly kind: (typeof COPY_KINDS)[keyof typeof COPY_KINDS];
  readonly requestID: string;
  readonly clear?: JsonObject;
  readonly payload?: JsonObject;
}

export async function writeCopyEvent(tx: WriteTx<ModelsScope>, event: CopyEvent): Promise<void> {
  await tx.append({
    kind: event.kind,
    subject: { type: COPY_SUBJECT_TYPE, id: event.requestID },
    clear: event.clear ?? {},
    payload: event.payload ?? {},
  });
}
