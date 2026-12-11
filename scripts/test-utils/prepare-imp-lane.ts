import type { LaneContext } from '@zgeoff/rig';
import { runLaneBuilds } from './run-lane-builds';

// A suite that starts nixie as a child process runs the test bundle, so the lane builds it from the
// checkout first: a bundle left from an earlier checkout runs that checkout's code.
export default function prepareImpLane(context: LaneContext): void {
  runLaneBuilds(context.environment, ['test:bundles', 'test:templates']);
}
