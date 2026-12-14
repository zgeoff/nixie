import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';
import type { ImagesRecordKind } from './images-record-kind';

export const imageNamedCodec = defineRecordCodec(
  'image.named' satisfies ImagesRecordKind,
  z.object({ image: z.string() }),
);
