// oxlint-disable new-cap -- oRPC names typed errors in capitals
import {
  apiImplementer,
  buildInputHash,
  probeLiveIdentity,
  readClientAction,
  requireCaller,
  writeClientAction,
} from '@heynixie/api';
import type { APIContext } from '@heynixie/api';
import type { Projects } from '@heynixie/projects';
import { forgetWidget } from '../widget/forget-widget';
import { listRetiredWidgets } from '../widget/list-retired-widgets';

const procedure = 'devices.forgetWidget';
const started = { status: 'started' as const };

export function createWidgetForgetProcedures(
  context: APIContext,
  readProjects: () => Projects | null,
) {
  return {
    listRetiredWidgets: apiImplementer.devices.listRetiredWidgets.handler(async (options) => {
      const caller = await requireCaller(
        context,
        options.context.sessionToken,
        options.errors.UNAUTHORIZED,
      );

      if (caller.scope !== 'full') {
        throw options.errors.UNAUTHORIZED();
      }

      return { widgets: await listRetiredWidgets(context.log) };
    }),
    forgetWidget: apiImplementer.devices.forgetWidget.handler(async (options) => {
      const caller = await requireCaller(
        context,
        options.context.sessionToken,
        options.errors.UNAUTHORIZED,
      );

      if (caller.scope !== 'full') {
        throw options.errors.UNAUTHORIZED();
      }

      const projects = readProjects();

      if (!projects) {
        throw options.errors.FEATURE_OFF({ data: { feature: 'devices' } });
      }

      const preview = options.input.preview;
      const clientActionID = options.input.clientActionID;
      const identityID = caller.identityID;

      const inputHash = buildInputHash({
        widget: preview.widget,
        instances: preview.instances.map((item) => item.instance),
      });

      const readEarlier = async () => {
        const earlier = await readClientAction(context.log.writer.db, clientActionID);

        if (
          earlier !== null &&
          (earlier.identityID !== identityID ||
            earlier.procedure !== procedure ||
            earlier.inputHash !== inputHash)
        ) {
          throw options.errors.CLIENT_ACTION_ID_REUSED();
        }

        return earlier;
      };

      const retry = await readEarlier();

      if (retry) {
        return started;
      }

      const result = await forgetWidget(context.log, projects, preview, async (tx) => {
        if (!(await probeLiveIdentity(tx, context, identityID))) {
          throw options.errors.UNAUTHORIZED();
        }

        const earlier = await readClientAction(tx, clientActionID);

        if (earlier !== null) {
          throw options.errors.CLIENT_ACTION_ID_REUSED();
        }

        await writeClientAction(tx, {
          clientActionID,
          identityID,
          procedure,
          inputHash,
          result: started,
          recordedAt: context.clock.now(),
        });
      });

      if ('error' in result) {
        const earlier = await readEarlier();

        if (!earlier) {
          throw options.errors.STALE();
        }
      }

      return started;
    }),
  };
}
