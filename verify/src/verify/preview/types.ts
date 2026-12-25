import type { z } from 'zod';
import type { previewSchema } from './preview-schema';

export type Preview = z.infer<typeof previewSchema>;
