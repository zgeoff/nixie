import type { z } from 'zod';
import type { ControlRoute } from './control-routes.ts';
import { controlRoutes } from './control-routes.ts';

export interface ControlHandlers {
  readonly isNixieRunning: () => boolean;

  readonly addReply: (reply: z.output<typeof controlRoutes.addReply.input>) => number;

  readonly advanceClock: (minutes: number) => number;

  // answers the time it moved the clock to, or null when no task with the name waits for one
  readonly advanceToTask: (name: string) => Promise<string | null>;

  readonly updateSandboxHost: (state: 'on' | 'off') => Promise<void>;

  // how many requests of the scripted model hold the text, after waiting for one to come
  readonly countModelRequests: (text: string) => Promise<number>;

  readonly readTasks: () => Promise<z.input<typeof controlRoutes.tasks.output>>;

  readonly readActionProposals: () => Promise<z.input<typeof controlRoutes.actionProposals.output>>;

  readonly readModelInput: () => z.input<typeof controlRoutes.modelInput.output>;

  readonly readDevices: () => Promise<z.input<typeof controlRoutes.devices.output>>;
}

export function serveControl(handlers: ControlHandlers): Bun.Server<undefined> {
  return Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    routes: {
      [controlRoutes.health.path]: {
        GET: makeRouteHandler(controlRoutes.health, () => ({
          isNixieRunning: handlers.isNixieRunning(),
        })),
      },
      [controlRoutes.tasks.path]: {
        GET: makeRouteHandler(controlRoutes.tasks, handlers.readTasks),
      },
      [controlRoutes.actionProposals.path]: {
        GET: makeRouteHandler(controlRoutes.actionProposals, handlers.readActionProposals),
      },
      [controlRoutes.modelInput.path]: {
        GET: makeRouteHandler(controlRoutes.modelInput, handlers.readModelInput),
      },
      [controlRoutes.devices.path]: {
        GET: makeRouteHandler(controlRoutes.devices, handlers.readDevices),
      },
      [controlRoutes.advanceClock.path]: {
        POST: makeRouteHandler(controlRoutes.advanceClock, (advance) => ({
          minutes: handlers.advanceClock(advance.minutes),
        })),
      },
      [controlRoutes.advanceToTask.path]: {
        POST: makeRouteHandler(controlRoutes.advanceToTask, async (task) => ({
          dueAt: await handlers.advanceToTask(task.name),
        })),
      },
      [controlRoutes.updateSandboxHost.path]: {
        POST: makeRouteHandler(controlRoutes.updateSandboxHost, async (host) => {
          await handlers.updateSandboxHost(host.state);

          return host;
        }),
      },
      [controlRoutes.modelReceived.path]: {
        POST: makeRouteHandler(controlRoutes.modelReceived, async (received) => ({
          requests: await handlers.countModelRequests(received.text),
        })),
      },
      [controlRoutes.addReply.path]: {
        POST: makeRouteHandler(controlRoutes.addReply, (reply) => ({
          replies: handlers.addReply(reply),
        })),
      },
    },
    fetch: answerUnknownPath,
  });
}

function makeRouteHandler<Input extends z.ZodType, Output extends z.ZodType>(
  route: ControlRoute<Input, Output>,
  answer: (input: z.output<Input>) => z.input<Output> | Promise<z.input<Output>>,
) {
  return async (request: Request): Promise<Response> => {
    const body: unknown = route.method === 'GET' ? {} : await request.json().catch(() => null);
    const parsed = route.input.safeParse(body);

    if (!parsed.success) {
      return Response.json({ error: parsed.error.message }, { status: 400 });
    }

    const answered = await answer(parsed.data);

    return Response.json(route.output.parse(answered));
  };
}

function answerUnknownPath(): Response {
  return new Response(null, { status: 404 });
}
