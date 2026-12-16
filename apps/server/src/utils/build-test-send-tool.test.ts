import { expect, test } from 'bun:test';
import { buildMockToolContext } from '@heynixie/tools/test-utils';
import { buildRecordingFetch } from '../test-utils/build-recording-fetch';
import { buildTestSendTool } from './build-test-send-tool';

test('it reads the deadline of a checked send from the provider harness through the fetch it is given', async () => {
  const recording = buildRecordingFetch(() => Response.json({ deadlineAt: 1_800_000_000_000 }));

  const tool = buildTestSendTool('checked', {
    providerURL: 'http://127.0.0.1:4200',
    fetch: recording.fetch,
  });

  const resolved = await tool.resolveDeadline?.({}, buildMockToolContext());

  expect({ resolved, requests: recording.requests }).toStrictEqual({
    resolved: { status: 'ok', deadlineAt: 1_800_000_000_000 },
    requests: [{ method: 'GET', url: 'http://127.0.0.1:4200/deadline' }],
  });
});
