import type { HttpClient } from '@wringer/http';
import { z } from 'zod';
import { controlRoutes } from './harness/control-routes';
import { pickCalendarWrittenRefusal } from './pick-calendar-written-refusal';
import { postControl } from './post-control';
import { refuseHarnessless } from './refuse-harnessless';
import { throwRefusal } from './throw-refusal';

const argsSchema = z.strictObject({
  count: z.int().nonnegative().optional(),
  sendUpdates: z.enum(['all', 'none']).optional(),
  guest: z.string().min(1).optional(),
});

interface CalendarWrittenContext {
  readonly target: string;
  readonly drivers: { readonly http: HttpClient };
}

// The `calendar written` command reads the event writes that the fake Calendar took, and fails with
// `check-failed` when their count, the emails the last one asked for, or the guest it holds differ
// from the expected ones. With no --count, it checks only the last write.
export const calendarWrittenCommand = {
  path: ['calendar', 'written'],
  summary:
    'Check that the last event write the fake Calendar took asked for --send-updates and has the guest --guest, and, with --count, that it took that many writes since the test build started',
  effect: 'read',
  args: argsSchema,
  data: controlRoutes.calendarWrites.output,
  run: async (args: z.output<typeof argsSchema>, ctx: CalendarWrittenContext) => {
    refuseHarnessless(ctx.target, 'calendar written');

    const read = await postControl(ctx.drivers.http, controlRoutes.calendarWrites, {});

    throwRefusal(pickCalendarWrittenRefusal(read.writes, args), read);

    return read;
  },
} as const;
