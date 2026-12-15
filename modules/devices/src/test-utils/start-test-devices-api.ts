import { onTestFinished } from 'bun:test';
import { sessionHooks } from '@heynixie/api';
import { startTestAPI } from '@heynixie/api/test-utils';
import type { Projects } from '@heynixie/projects';
import { buildDeviceSessionHook } from '../api/build-device-session-hook';
import { buildDevicesFeatureProcedures } from '../api/build-devices-feature-procedures';
import { readPackageBodyFields } from '../api/read-package-body-fields';
import { createDeviceStreams } from '../stream/create-device-streams';
import { startTestProjects } from './start-test-projects';

type StartTestAPI = typeof startTestAPI;

// The API of a nixie whose config has the devices section: the device procedures, pages and stream
// are mounted over the shared streams, and the device row follows each session. The hooks empty when
// the test ends.
export async function startTestDevicesAPI(...args: Parameters<StartTestAPI>): Promise<
  Awaited<ReturnType<StartTestAPI>> & {
    readonly streams: ReturnType<typeof createDeviceStreams>;
    readonly projects: Projects;
  }
> {
  const [settings, options] = args;
  let projects: Projects | null = null;
  const built: { streams: ReturnType<typeof createDeviceStreams> | null } = { streams: null };

  sessionHooks.set([buildDeviceSessionHook()]);

  onTestFinished(() => {
    sessionHooks.set([]);
  });

  const api = await startTestAPI(settings, {
    ...options,
    features: [...(options?.features ?? []), 'devices'],
    extend: (base) => {
      const streams = createDeviceStreams({ clock: base.contextClock });

      built.streams = streams;

      const added = options?.extend?.(base);

      return {
        bodyFieldReaders: [readPackageBodyFields, ...(added?.bodyFieldReaders ?? [])],
        readFeatureProcedures: () => ({
          ...added?.readFeatureProcedures?.(),
          ...buildDevicesFeatureProcedures(streams, () => projects),
        }),
      };
    },
  });

  if (built.streams === null) {
    throw new Error('the test API did not build the device streams');
  }

  projects = await startTestProjects(api.context.log);

  return Object.assign(api, { streams: built.streams, projects });
}
