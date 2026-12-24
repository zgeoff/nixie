import { expect, test } from 'bun:test';
import { useNoTool } from './use-no-tool.ts';

test('it refuses each use by its name', async () => {
  const outcome = await useNoTool({
    threadID: 'home',
    toolUseID: 'use-1',
    name: 'shed_look',
    input: {},
    seen: [],
    seenItems: [],
    loaded: null,
    signal: new AbortController().signal,
  });

  expect(outcome).toStrictEqual({
    kind: 'invalid',
    text: 'the regular shed_look',
    isError: true,
    sources: [],
    isPrivate: false,
  });
});
