import { createFilesService } from './create-files-service.ts';
import { createFilesUse } from './create-files-use.ts';

// The distribution turns the service on with files.create(), and a feature lists files.use() in its
// uses.
export const files = {
  create: createFilesService,
  use: createFilesUse,
} as const;
