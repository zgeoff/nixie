import { expect, test } from 'bun:test';
import {
  buildMockInputAddedRecord,
  buildMockTranscriptOpenedRecord,
} from '@heynixie/models/test-utils';
import { collectSkillsSeen } from './collect-skills-seen';
import { collectTranscript } from './collect-transcript';

test.each([
  { when: 'a second call in the same message', before: 2, expected: [] },
  {
    when: 'a new request after a restart',
    before: 6,
    expected: [{ name: 'tide-tables', skillHash: 'sha256:a' }],
  },
])('it counts only instructions the model saw before $when', (row) => {
  const transcript = [
    buildMockTranscriptOpenedRecord({ sequence: 1 }),
    buildMockInputAddedRecord({
      sequence: 4,
      payload: { source: 'tool', callKey: '2:0', result: 3 },
      messages: [
        {
          role: 'result',
          call: 0,
          isError: true,
          content: [{ type: 'text', text: 'Read the tide table.' }],
        },
      ],
      skillsShown: [{ name: 'tide-tables', skillHash: 'sha256:a' }],
    }),
  ];

  expect(collectSkillsSeen(transcript, row.before)).toStrictEqual(row.expected);
});

test('it drops skills the previous transcript held after compaction', () => {
  const records = [
    buildMockTranscriptOpenedRecord({ sequence: 1 }),
    buildMockInputAddedRecord({
      sequence: 4,
      payload: { source: 'tool', callKey: '2:0', result: 3 },
      messages: [
        {
          role: 'result',
          call: 0,
          isError: true,
          content: [{ type: 'text', text: 'Read the tide table.' }],
        },
      ],
      skillsShown: [{ name: 'tide-tables', skillHash: 'sha256:a' }],
    }),
    buildMockTranscriptOpenedRecord({ sequence: 5 }),
  ];

  expect(collectSkillsSeen(collectTranscript(records), 6)).toStrictEqual([]);
});
