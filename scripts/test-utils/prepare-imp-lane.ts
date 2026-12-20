import type { LaneContext } from '@zgeoff/rig';

// Every imp test needs these, and a lane that skipped its tests for want of one would look green.
const REQUIRED = [
  'NIXIE_IMP_TEST_URL',
  'NIXIE_IMP_TEST_TOKEN',
  'NIXIE_IMP_TEST_IMAGE',
  'NIXIE_IMP_TEST_NEXT_IMAGE',
  'NIXIE_IMP_TEST_HOST_ADDRESSES',
] as const;

export default function prepareImpLane(context: LaneContext): void {
  const missing = REQUIRED.filter((name) => (context.environment[name] ?? '') === '');

  if (missing.length > 0) {
    throw new Error(
      `the imp lane needs ${missing.join(', ')}; set them as docs/runbooks/imp-isolation-tests.md says`,
    );
  }
}
