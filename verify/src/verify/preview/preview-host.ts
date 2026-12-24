import type { Host } from '@wringer/core';
import { WringerError } from '@wringer/core';
import { toSettledResult } from '@zgeoff/std';
import type { z } from 'zod';
import type { ControlRoute } from '../harness/control-routes.ts';
import { controlRoutes } from '../harness/control-routes.ts';
import { sendControlRequest } from '../send-control-request.ts';
import { previewDatabaseClient, previewLogReader } from './constants.ts';

const retryMs = 1000;

// A preview is reached through its link alone, so it runs no command. The 2 that the drivers ask for
// go over http: the database's client and the reader of the log, each with the preview's origin next.
export const previewHost: Host = {
  kind: 'ssh',
  run: async (request) => {
    const [program, origin = ''] = request.argv;

    if (program !== previewDatabaseClient) {
      throw new WringerError('usage', {
        message: 'A preview is reached through its link alone, so no command runs on its machine.',
        hint: 'Drive the page, or run the command with `--target local`.',
      });
    }

    const script = { script: request.stdin ?? '' };

    const asked = await toSettledResult(
      callPreview(origin, controlRoutes.query, script, request.signal),
    );

    // the cause can name the preview's private address
    if (asked.status === 'rejected') {
      throw new WringerError('environment', {
        message: 'the preview did not answer the query',
        hint: 'Run `bun verify attach --restart`.',
      });
    }

    return asked.value;
  },
  follow: async (request) => {
    const [program, origin = ''] = request.argv;

    if (program !== previewLogReader) {
      return 1;
    }

    const place = { start: '', after: 0 };

    while (!request.signal.aborted) {
      const asked = await toSettledResult(
        callPreview(origin, controlRoutes.logs, place, request.signal),
      );

      if (asked.status === 'fulfilled') {
        place.start = asked.value.start;
        place.after = asked.value.after;

        for (const line of asked.value.lines) {
          request.onLine(line);
        }
      } else {
        // the preview is starting again
        await Bun.sleep(retryMs);
      }
    }

    return 0;
  },
};

async function callPreview<Input extends z.ZodType, Output extends z.ZodType>(
  origin: string,
  route: ControlRoute<Input, Output>,
  input: z.input<Input>,
  signal: AbortSignal | undefined,
): Promise<z.output<Output>> {
  const response = await sendControlRequest(new URL(route.path, origin), {
    method: 'POST',
    body: JSON.stringify(input),
    ...(signal === undefined ? {} : { signal }),
  });

  if (!response.ok) {
    throw new Error(`the preview answered ${String(response.status)}`);
  }

  const answer: unknown = await response.json();

  return route.output.parse(answer);
}
