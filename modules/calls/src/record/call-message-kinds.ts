import type { RecordKind } from '@heynixie/log/records';
import { callSpokeCodec } from './call-spoke-codec';

// The call kinds whose text the API carries as a message, which the server registers with it. A line
// that the speech layer said is one, so the call screen can caption it.
export const callMessageKinds: readonly RecordKind[] = [callSpokeCodec.kind];
