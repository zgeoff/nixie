import { expect, test } from 'bun:test';
import type { ThreadMessage } from '../../types.ts';
import { collectNamedSubjects } from './collect-named-subjects.ts';

function setupTest() {
  return {
    build: (text: string | null, fileID: string): ThreadMessage => ({
      messageID: 'm-1',
      atMs: 1,
      from: 'owner',
      text,
      source: { type: 'message', id: 'm-1' },
      named: [{ type: 'files.file', id: fileID }],
    }),
  };
}

test('it collects what the messages name, of those that still have words', () => {
  const ctx = setupTest();

  expect(collectNamedSubjects([ctx.build('A file.', 'f-1'), ctx.build(null, 'f-2')])).toStrictEqual(
    [{ type: 'files.file', id: 'f-1' }],
  );
});
