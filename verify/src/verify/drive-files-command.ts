import type { HttpClient } from '@wringer/http';
import { z } from 'zod';
import { controlRoutes } from './harness/control-routes';
import { postControl } from './post-control';
import { refuseHarnessless } from './refuse-harnessless';

interface DriveFilesContext {
  readonly target: string;
  readonly drivers: { readonly http: HttpClient };
}

// The `drive files` command lists the files the fake Drive holds, and checks no value.
export const driveFilesCommand = {
  path: ['drive', 'files'],
  summary: 'List each file the fake Drive holds, with its name and text',
  effect: 'read',
  args: z.strictObject({}),
  data: controlRoutes.driveFiles.output,
  run: (_args: Record<string, never>, ctx: DriveFilesContext) => {
    refuseHarnessless(ctx.target, 'drive files');

    return postControl(ctx.drivers.http, controlRoutes.driveFiles, {});
  },
} as const;
