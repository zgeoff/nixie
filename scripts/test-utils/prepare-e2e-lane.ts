import type { LaneContext } from '@zgeoff/rig';
import { runLaneBuilds } from './run-lane-builds';

// rig builds each program that rig.config.ts declares. The suites also need the encoder's model
// files, the test computer's headless browser, the previous release, and the server's test and
// release bundles, which take longer to make than a test's limit.
export default function prepareE2ELane(context: LaneContext): void {
  runLaneBuilds(context.environment, [
    'models',
    'test:chromium',
    'test:bundles',
    'test:previous-release-build',
  ]);
}
