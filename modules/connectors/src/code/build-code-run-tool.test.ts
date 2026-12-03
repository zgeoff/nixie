import { expect, test } from 'bun:test';
import { createFakeClock } from '@zgeoff/testing/clock';
import { buildStubSandboxAdapter } from '../test-utils/build-stub-sandbox-adapter';
import { startTestLog } from '../test-utils/start-test-log';
import { buildCodeRunTool } from './build-code-run-tool';
import { codeRunGrants } from './code-run-grants';

async function setupTest() {
  const clock = createFakeClock({ startMs: 1_000_000 });

  const log = await startTestLog(clock);

  return {
    buildTool: () =>
      buildCodeRunTool({
        log,
        adapter: buildStubSandboxAdapter(() => Promise.resolve(0)),
        clock,
        logger: () => {},
        image: 'nixie-code-dddddddddddd',
        imageLongEdge: 1568,
        notes: { readBody: () => Promise.resolve(null) },
        readSkills: () => Promise.resolve({ kind: 'ok', skills: [] }),
      }),
  };
}

test.each([
  ['its sandbox', codeRunGrants.runsIn],
  ['its network', `network ${codeRunGrants.network}`],
  ['its credentials', `credentials ${codeRunGrants.credentials}`],
  ['its skills', `skill you name ${codeRunGrants.skills}`],
])('it states %s in the description in the words the approval card uses', async (_, words) => {
  const ctx = await setupTest();

  expect(ctx.buildTool().description).toInclude(words);
});
