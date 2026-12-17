import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';
import type { HandoffRecordKind } from './handoff-record-kind';

export const deliverySentCodec = defineRecordCodec(
  'delivery.sent' satisfies HandoffRecordKind,
  z.object({ key: z.string(), receipt: z.enum(['accepted', 'repeat']) }),
);
