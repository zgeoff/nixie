import { streamWhileOpen } from '@heynixie/api';
import type { FeatureProcedures } from '@heynixie/api';
import type { Projects } from '@heynixie/projects';
import type { DeviceStreams } from '../stream/create-device-streams';
import { answerPageRequest } from './answer-page-request';
import { createDeviceProcedures } from './create-device-procedures';
import { createWidgetForgetProcedures } from './create-widget-forget-procedures';
import { createWidgetInspectionProcedures } from './create-widget-inspection-procedures';
import { requireDevice } from './require-device';
import { streamLiveDevice } from './stream-live-device';

// What the devices feature adds to the API when it is on: its procedures, the routes of its pages
// and the device form of the live stream. The streams are the ones the whole server shares.
export function buildDevicesFeatureProcedures(
  streams: DeviceStreams,
  readProjects: () => Projects | null,
): Pick<FeatureProcedures, 'devices' | 'devicePages' | 'deviceStream'> {
  return {
    devices: (context) => ({
      ...createDeviceProcedures(streams, context),
      ...createWidgetForgetProcedures(context, readProjects),
      ...createWidgetInspectionProcedures(context, readProjects),
    }),
    devicePages: (context, request) =>
      answerPageRequest(streams, { log: context.log, clock: context.clock, readProjects }, request),
    deviceStream: async (context, request) => {
      const caller = await requireDevice(context, request.sessionToken, {
        buildUnauthorized: request.buildUnauthorized,
        buildNotADevice: request.buildNotADevice,
      });

      const open = (signal: AbortSignal | undefined) =>
        streamLiveDevice(streams, context, {
          device: caller.device,
          token: request.sessionToken,
          isKeptActive: caller.caller.scope === 'device',
          pixels: request.pixels,
          signal,
        });

      return caller.caller.scope === 'device'
        ? open(request.signal)
        : streamWhileOpen(context, {
            identityID: caller.caller.identityID,
            signal: request.signal,
            open,
          });
    },
  };
}
