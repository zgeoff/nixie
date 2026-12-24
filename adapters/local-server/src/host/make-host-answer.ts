// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import { hostContract } from '@heynixie/contract/host';
import { guardBody } from '@heynixie/logger';
import { ORPCError, implement } from '@orpc/server';
import { RPCHandler } from '@orpc/server/fetch';
import type { AttachedParts, HostCommands } from '../types.ts';

interface StartingErrors {
  readonly STARTING: () => Error;
}

// Answers the operator's calls with the host's commands, once a host runs.
export function makeHostAnswer(
  readParts: () => AttachedParts | null,
  onFault: (error: unknown) => void,
): (request: Request) => Promise<Response> {
  const implementer = implement(hostContract);

  const requireCommands = (errors: StartingErrors): HostCommands => {
    const parts = readParts();

    if (parts === null) {
      throw errors.STARTING();
    }

    return parts.commands;
  };

  const handler = new RPCHandler(
    implementer.router({
      health: implementer.health.handler(
        () => readParts()?.commands.readHealth() ?? { status: 'unready', parts: [] },
      ),
      issueCode: implementer.issueCode.handler((call) => requireCommands(call.errors).issueCode()),
      ping: implementer.ping.handler((call) => {
        requireCommands(call.errors);

        return {};
      }),
      backup: implementer.backup.handler((call) => {
        const backup = requireCommands(call.errors).backup;

        if (backup === undefined) {
          throw call.errors.UNSUPPORTED();
        }

        return backup(call.input.folder);
      }),
      stageBackup: implementer.stageBackup.handler((call) => {
        const stageBackup = requireCommands(call.errors).stageBackup;

        if (stageBackup === undefined) {
          throw call.errors.UNSUPPORTED();
        }

        return stageBackup();
      }),
      exportLog: implementer.exportLog.handler((call) => {
        const exportLog = requireCommands(call.errors).exportLog;

        if (exportLog === undefined) {
          throw call.errors.UNSUPPORTED();
        }

        return exportLog(call.input.path);
      }),
      listSessions: implementer.listSessions.handler((call) => {
        const listSessions = requireCommands(call.errors).listSessions;

        if (listSessions === undefined) {
          throw call.errors.UNSUPPORTED();
        }

        return listSessions();
      }),
      renameSession: implementer.renameSession.handler((call) => {
        const renameSession = requireCommands(call.errors).renameSession;

        if (renameSession === undefined) {
          throw call.errors.UNSUPPORTED();
        }

        return renameSession(call.input.sessionID, call.input.deviceName);
      }),
      listPasskeys: implementer.listPasskeys.handler((call) => {
        const listPasskeys = requireCommands(call.errors).listPasskeys;

        if (listPasskeys === undefined) {
          throw call.errors.UNSUPPORTED();
        }

        return listPasskeys();
      }),
      revokePasskey: implementer.revokePasskey.handler((call) => {
        const revokePasskey = requireCommands(call.errors).revokePasskey;

        if (revokePasskey === undefined) {
          throw call.errors.UNSUPPORTED();
        }

        return revokePasskey(call.input.passkeyID);
      }),
      act: implementer.act.handler(async (call) => {
        const answer = await requireCommands(call.errors).act?.(call.input);

        if (answer === undefined || answer === null) {
          throw call.errors.UNSUPPORTED();
        }

        return answer;
      }),
    }),
    {
      interceptors: [
        // oRPC answers any error as a refusal, so nobody else hears of one that is no refusal.
        async (call) => {
          try {
            return await call.next();
          } catch (error) {
            if (!(error instanceof ORPCError)) {
              onFault(error);
            }

            throw error;
          }
        },
      ],
    },
  );

  return async (request) => {
    if (!URL.canParse(request.url)) {
      return new Response(null, { status: 400 });
    }

    const result = await handler.handle(request, { prefix: '/rpc' });

    return result.matched
      ? guardBody(result.response, onFault)
      : new Response('not found', { status: 404 });
  };
}
