import type { Log } from '@heynixie/log/records';
import type { Projects } from '@heynixie/projects';
import type { DeviceStreams } from '../stream/create-device-streams';

export interface PageRequestSource {
  readonly readProjects?: () => Projects | null;
  readonly log: Pick<Log, 'deploymentKey' | 'writer'>;
  readonly nowMs: number;
  readonly streams: Pick<DeviceStreams, 'tickets'>;
}
