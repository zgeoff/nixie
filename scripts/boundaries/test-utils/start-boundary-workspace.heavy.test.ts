import { expect, onTestFinished, test } from 'bun:test';
import { startBoundaryWorkspace } from './start-boundary-workspace.ts';

test('it passes every check on a workspace that keeps every boundary', async () => {
  const workspace = await startBoundaryWorkspace();

  onTestFinished(() => workspace.remove());

  const checks = await workspace.runChecks();

  expect(checks).toStrictEqual({
    boundaries: 'pass',
    lint: 'pass',
    nameLeaks: 'pass',
    typecheck: 'pass',
  });
});
