import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';
import type { ConnectionRecordKind } from './connection-record-kind';

const kind = 'connection.turned_on' satisfies ConnectionRecordKind;

// The user turned a connection that was off back on. The grant never changed, so no consent ran.
export const turnedOnCodec = defineRecordCodec(kind, z.object({ connection: z.string() }));
