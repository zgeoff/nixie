import { z } from 'zod';

export const projectConfigSchema = z
  .strictObject({
    project_bytes: z
      .int()
      .positive()
      .default(256 * 1024 * 1024)
      .describe('Maximum file bytes per project across all revisions. Unchanged files count once.'),
    total_bytes: z
      .int()
      .positive()
      .default(4 * 1024 * 1024 * 1024)
      .describe(
        'Maximum file bytes across all projects and revisions. At the limit, edits fail without deleting history.',
      ),
  })
  .transform((value) => ({ projectBytes: value.project_bytes, totalBytes: value.total_bytes }));
