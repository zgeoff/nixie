import { expect, onTestFinished, test } from 'bun:test';
import { startStubDeferringToolServer } from './start-stub-deferring-tool-server';

test('it lists note_archive with the key that defers it and note_read with none', async () => {
  const tools = startStubDeferringToolServer();

  onTestFinished(() => tools.stop());

  const response = await fetch(tools.config.url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
  });

  const text = await response.text();

  expect(text).toInclude(
    '"_meta":{"anthropic/alwaysLoad":false,"anthropic/searchHint":"archive a note"}',
  );

  expect(text.match(/anthropic\/alwaysLoad/gu)).toHaveLength(1);
});

test('it records the name of each tool that a call reaches', async () => {
  const tools = startStubDeferringToolServer();

  onTestFinished(() => tools.stop());

  await fetch(tools.config.url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'note_archive', arguments: { name: 'a' } },
    }),
  });

  expect(tools.calls).toStrictEqual(['note_archive']);
});
