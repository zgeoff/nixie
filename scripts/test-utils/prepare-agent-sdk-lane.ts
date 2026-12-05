import type { LaneContext } from '@zgeoff/rig';
import { runLaneBuilds } from './run-lane-builds';

// Each suite that starts nixie copies the migrated-data template, and the first one built it inside
// its own limit, which took over 5 s on a CI runner.
export default function prepareAgentSDKLane(context: LaneContext): void {
  runLaneBuilds(context.environment, ['test:guest-bundles', 'test:templates']);
}
