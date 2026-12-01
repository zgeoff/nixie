import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';
import type { ConnectionRecordKind } from './connection-record-kind';

const kind = 'connection.turned_off' satisfies ConnectionRecordKind;

// The user turned a connection off. The record names the connection by its ID and holds no label.
export const turnedOffCodec = defineRecordCodec(kind, z.object({ connection: z.string() }));
