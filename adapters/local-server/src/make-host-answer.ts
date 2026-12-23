// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import { hostContract } from '@heynixie/contract/host';
import { implement } from '@orpc/server';
import { RPCHandler } from '@orpc/server/fetch';
import type { AttachedParts, HostCommands } from './types.ts';

interface StartingErrors {
  readonly STARTING: () => Error;
}

// Answers the operator's calls with the host's commands, once a host runs.
export function makeHostAnswer(
  readParts: () => AttachedParts | null,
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
      health: implementer.health.handler(() => ({
        status: readParts()?.health.readStatus() ?? 'unready',
      })),
      issueCode: implementer.issueCode.handler((call) => requireCommands(call.errors).issueCode()),
      ping: implementer.ping.handler((call) => {
        requireCommands(call.errors);

        return {};
      }),
      backup: implementer.backup.handler((call) =>
        requireCommands(call.errors).backup(call.input.folder),
      ),
      exportLog: implementer.exportLog.handler((call) =>
        requireCommands(call.errors).exportLog(call.input.path),
      ),
    }),
  );

  return async (request) => {
    const result = await handler.handle(request, { prefix: '/rpc' });

    return result.matched ? result.response : new Response('not found', { status: 404 });
  };
}
