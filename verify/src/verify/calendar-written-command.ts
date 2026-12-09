import type { HttpClient } from '@wringer/http';
import { z } from 'zod';
import { controlRoutes } from './harness/control-routes';
import { postControl } from './post-control';
import { refuseHarnessless } from './refuse-harnessless';

interface CalendarWrittenContext {
  readonly target: string;
  readonly drivers: { readonly http: HttpClient };
}

// The `calendar written` command lists the event writes the fake Calendar took. It checks no value:
// an agent finds the event its check made in the list, and an exact check of a write is a test.
export const calendarWrittenCommand = {
  path: ['calendar', 'written'],
  summary:
    'List each event write the fake Calendar took since the test build started, oldest first, with the emails it asked Google for and its guests',
  effect: 'read',
  args: z.strictObject({}),
  data: controlRoutes.calendarWrites.output,
  run: (_args: Record<string, never>, ctx: CalendarWrittenContext) => {
    refuseHarnessless(ctx.target, 'calendar written');

    return postControl(ctx.drivers.http, controlRoutes.calendarWrites, {});
  },
} as const;
