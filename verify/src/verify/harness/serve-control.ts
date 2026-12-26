import type { z } from 'zod';
import type { ControlRoute } from './control-routes.ts';
import { controlRoutes } from './control-routes.ts';
import { isControlCaller } from './is-control-caller.ts';
import type { RouteHandler } from './types.ts';

type ControlRoutes = typeof controlRoutes;

export type ControlHandlers = {
  readonly [Name in keyof ControlRoutes]: (
    input: z.output<ControlRoutes[Name]['input']>,
  ) => z.input<ControlRoutes[Name]['output']> | Promise<z.input<ControlRoutes[Name]['output']>>;
};

interface ControlServerOptions {
  readonly port: number;

  // more routes, which answer any caller
  readonly routes: Readonly<Record<string, RouteHandler>>;
}

export function serveControl(
  handlers: ControlHandlers,
  options: ControlServerOptions,
): Bun.Server<undefined> {
  const routes = controlRoutes;

  return Bun.serve({
    hostname: '127.0.0.1',
    port: options.port,

    // a read of the log waits for its next line
    idleTimeout: 0,
    routes: {
      ...options.routes,
      [routes.health.path]: makeRouteHandler(routes.health, handlers.health),
      [routes.resetData.path]: makeRouteHandler(routes.resetData, handlers.resetData),
      [routes.logs.path]: makeRouteHandler(routes.logs, handlers.logs),
      [routes.query.path]: makeRouteHandler(routes.query, handlers.query),
      [routes.addReply.path]: makeRouteHandler(routes.addReply, handlers.addReply),
      [routes.sendUpload.path]: makeRouteHandler(routes.sendUpload, handlers.sendUpload),
      [routes.postMessage.path]: makeRouteHandler(routes.postMessage, handlers.postMessage),
      [routes.advanceClock.path]: makeRouteHandler(routes.advanceClock, handlers.advanceClock),
      [routes.advanceToTask.path]: makeRouteHandler(routes.advanceToTask, handlers.advanceToTask),
      [routes.updateSandboxHost.path]: makeRouteHandler(
        routes.updateSandboxHost,
        handlers.updateSandboxHost,
      ),
      [routes.toolServer.path]: makeRouteHandler(routes.toolServer, handlers.toolServer),
      [routes.deliverText.path]: makeRouteHandler(routes.deliverText, handlers.deliverText),
      [routes.textProvider.path]: makeRouteHandler(routes.textProvider, handlers.textProvider),
      [routes.updateDisk.path]: makeRouteHandler(routes.updateDisk, handlers.updateDisk),
      [routes.shipBackup.path]: makeRouteHandler(routes.shipBackup, handlers.shipBackup),
      [routes.backups.path]: makeRouteHandler(routes.backups, handlers.backups),
      [routes.restoreBackup.path]: makeRouteHandler(routes.restoreBackup, handlers.restoreBackup),
      [routes.updatePlanSignIn.path]: makeRouteHandler(
        routes.updatePlanSignIn,
        handlers.updatePlanSignIn,
      ),
      [routes.answerRecording.path]: makeRouteHandler(
        routes.answerRecording,
        handlers.answerRecording,
      ),
      [routes.listenerReceived.path]: makeRouteHandler(
        routes.listenerReceived,
        handlers.listenerReceived,
      ),
      [routes.updateCodingService.path]: makeRouteHandler(
        routes.updateCodingService,
        handlers.updateCodingService,
      ),
      [routes.updateCodingSession.path]: makeRouteHandler(
        routes.updateCodingSession,
        handlers.updateCodingSession,
      ),
      [routes.codingSessions.path]: makeRouteHandler(
        routes.codingSessions,
        handlers.codingSessions,
      ),
      [routes.deliverMail.path]: makeRouteHandler(routes.deliverMail, handlers.deliverMail),
      [routes.answerSends.path]: makeRouteHandler(routes.answerSends, handlers.answerSends),
      [routes.mailService.path]: makeRouteHandler(routes.mailService, handlers.mailService),
      [routes.deliverGmail.path]: makeRouteHandler(routes.deliverGmail, handlers.deliverGmail),
      [routes.gmailSent.path]: makeRouteHandler(routes.gmailSent, handlers.gmailSent),
      [routes.calendarWritten.path]: makeRouteHandler(
        routes.calendarWritten,
        handlers.calendarWritten,
      ),
      [routes.driveFiles.path]: makeRouteHandler(routes.driveFiles, handlers.driveFiles),
      [routes.speak.path]: makeRouteHandler(routes.speak, handlers.speak),
      [routes.updateSpeechService.path]: makeRouteHandler(
        routes.updateSpeechService,
        handlers.updateSpeechService,
      ),
      [routes.updateModelService.path]: makeRouteHandler(
        routes.updateModelService,
        handlers.updateModelService,
      ),
      [routes.speechSessions.path]: makeRouteHandler(
        routes.speechSessions,
        handlers.speechSessions,
      ),
      [routes.modelReceived.path]: makeRouteHandler(routes.modelReceived, handlers.modelReceived),
      [routes.modelInput.path]: makeRouteHandler(routes.modelInput, handlers.modelInput),
      [routes.tasks.path]: makeRouteHandler(routes.tasks, handlers.tasks),
      [routes.actionProposals.path]: makeRouteHandler(
        routes.actionProposals,
        handlers.actionProposals,
      ),
      [routes.devices.path]: makeRouteHandler(routes.devices, handlers.devices),
    },
    fetch: answerOtherPath,
  });
}

function makeRouteHandler<Input extends z.ZodType, Output extends z.ZodType>(
  route: ControlRoute<Input, Output>,
  answer: (input: z.output<Input>) => z.input<Output> | Promise<z.input<Output>>,
): RouteHandler {
  return async (request) => {
    if (!isControlCaller(request)) {
      return Response.json({ error: 'only the verify CLI may call this' }, { status: 403 });
    }

    const text = await request.text();

    const parsed = route.input.safeParse(parseBody(text));

    if (!parsed.success) {
      return Response.json({ error: parsed.error.message }, { status: 400 });
    }

    try {
      const answered = await answer(parsed.data);

      return Response.json(route.output.parse(answered));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);

      return Response.json({ error: message }, { status: 500 });
    }
  };
}

// a route with no input needs no body
function parseBody(text: string): unknown {
  try {
    return text === '' ? {} : JSON.parse(text);
  } catch {
    return null;
  }
}

// `/` says only that the program listens, for the http driver's own check.
function answerOtherPath(request: Request): Response {
  return new Response(null, { status: new URL(request.url).pathname === '/' ? 200 : 404 });
}
