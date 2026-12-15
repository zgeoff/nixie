import { expect, test } from 'bun:test';
import { buildMockLogRecord } from '@heynixie/log/test-utils';
import { buildActivityPrompt } from './read-activity-prompt';

test('it scrubs before clipping and keeps four recent calls and their results within the byte limit', () => {
  const calls = ['rain', 'hail', 'snow', 'sun', 'fog'].map((tool) =>
    buildMockLogRecord({
      kind: 'tool_called',
      payload: { tool, callID: tool, runID: 'forecast' },
      erasable: {
        status: 'readable',
        fields: { input: { place: 'marked"town', detail: '☂'.repeat(600) } },
      },
    }),
  );

  const result = buildMockLogRecord({
    kind: 'tool_result',
    payload: { callID: 'hail', runID: 'forecast', outcome: 'result' },
    erasable: { status: 'readable', fields: { location: 'marked"town', day: 'Tuesday' } },
  });

  const prompt = buildActivityPrompt(calls, [result], (text) =>
    text.replaceAll('marked"town', 'removed'),
  );

  expect(prompt).not.toContain('marked');
  expect(prompt).not.toContain('fog');
  expect(prompt).toContain('removed');
  expect(prompt).toContain('Tuesday');
  expect(prompt).not.toContain('�');
  expect(new TextEncoder().encode(prompt).length).toBeLessThanOrEqual(4096);
});
