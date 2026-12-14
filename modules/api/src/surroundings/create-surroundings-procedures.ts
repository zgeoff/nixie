import { buildTransactionLog, withWriteTransaction } from '@heynixie/log/records';
import {
  readSurroundings,
  surroundingsCodec,
  writeInboxRecordsInTransaction,
} from '@heynixie/tasks/inbox';
import { conversationTaskID } from '@heynixie/tasks/task';
import { requireCaller } from '../memory/require-caller';
import type { APIContext } from '../types';
import { apiImplementer } from '../utils/api-implementer';
import { probeLiveIdentity } from '../utils/probe-live-identity';

export function createSurroundingsProcedures(context: APIContext) {
  return {
    read: apiImplementer.surroundings.read.handler(async (options) => {
      await requireCaller(context, options.context.sessionToken, options.errors.UNAUTHORIZED);

      return { ...(await readSurroundings(context.log)), agentName: context.settings.agentName };
    }),

    set: apiImplementer.surroundings.set.handler(async (options) => {
      const caller = await requireCaller(
        context,
        options.context.sessionToken,
        options.errors.UNAUTHORIZED,
      );

      return withWriteTransaction(context.log.writer, async (tx) => {
        if (!(await probeLiveIdentity(tx, context, caller.identityID))) {
          // oxlint-disable-next-line new-cap -- oRPC names typed errors by their upper-case codes
          throw options.errors.UNAUTHORIZED();
        }

        const current = await readSurroundings(buildTransactionLog(context.log, tx));

        const hasCompany = options.input.hasCompany;
        const version = options.input.version;

        if (current.hasCompany === hasCompany || current.version !== version) {
          return current;
        }

        const next = { hasCompany, version: version + 1 };

        await writeInboxRecordsInTransaction(tx, context, [
          {
            kind: surroundingsCodec.kind,
            thread: conversationTaskID,
            definitions: context.definitions(),
            payload: surroundingsCodec.encode(next),
          },
        ]);

        return next;
      });
    }),
  };
}
