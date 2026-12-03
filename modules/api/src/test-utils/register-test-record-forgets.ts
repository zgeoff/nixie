import type { ErasureRegistry } from '@heynixie/log/erasure';
import type { LogIndexErasure } from '@heynixie/memory';
import { noLogIndex } from '@heynixie/memory/test-utils';
import { imageErasableDescriptor } from '../erasable/image-erasable-descriptor';
import { recordErasableDescriptor } from '../erasable/record-erasable-descriptor';
import { buildImageErasable } from '../image/erasure/build-image-erasable';
import { buildRecordErasable } from '../record/erasure/build-record-erasable';
import type { APIContext, RecordForgets } from '../types';

// Registers the record and the image on a runner, as the server does, and answers their handles.
export function registerTestRecordForgets(
  context: APIContext,
  runner: ErasureRegistry,
  logIndex: LogIndexErasure = noLogIndex,
): RecordForgets {
  return {
    record: runner.register({
      ...recordErasableDescriptor,
      ...buildRecordErasable(context, logIndex),
    }),
    image: runner.register({ ...imageErasableDescriptor, ...buildImageErasable(context) }),
  };
}
