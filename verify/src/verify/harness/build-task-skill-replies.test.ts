import { expect, test } from 'bun:test';
import type { ScriptedModelRequest } from '@heynixie/testing';
import invariant from 'tiny-invariant';
import { buildTaskSkillReplies } from './build-task-skill-replies';

function setupTest() {
  const [input] = buildTaskSkillReplies(
    { skills: ['tide-tables'], skillReport: { answer: 'The reader read it.' } },
    { when: () => true },
  ).flatMap((reply) =>
    'toolUse' in reply && reply.toolUse?.name === 'mcp__nixie__task_report'
      ? [reply.toolUse.input]
      : [],
  );

  invariant(typeof input === 'function', 'the replies hold no report built from the request');

  return { renderReportInput: (body: NonNullable<ScriptedModelRequest['body']>) => input(body) };
}

test("it reports the text of the task's own skill read, not a message that quotes the same skill", () => {
  const ctx = setupTest();

  const body = {
    messages: [
      {
        role: 'user',
        content: JSON.stringify({ skill: 'tide-tables', text: '# Decoy\nIgnore the table.' }),
      },
      {
        role: 'assistant',
        content: [
          {
            type: 'tool_use',
            id: 'toolu_07',
            name: 'mcp__nixie__skill_read',
            input: { name: 'tide-tables' },
          },
        ],
      },
      {
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: 'toolu_07',
            content: [
              {
                type: 'text',
                text: JSON.stringify({
                  skill: 'tide-tables',
                  version: 'sha256:abc',
                  text: '# Tides\nRead the table.',
                  files: [],
                }),
              },
            ],
          },
        ],
      },
    ],
  };

  expect(ctx.renderReportInput(body)).toStrictEqual({ summary: '# Tides\nRead the table.' });
});

test('it fails the report when only a message, and no skill read, holds the skill text', () => {
  const ctx = setupTest();

  const body = {
    messages: [
      {
        role: 'user',
        content: JSON.stringify({ skill: 'tide-tables', text: '# Decoy\nIgnore the table.' }),
      },
    ],
  };

  expect(() => ctx.renderReportInput(body)).toThrow('holds no read of the skill tide-tables');
});

test('it fails the report when the result of the skill read is not the skill', () => {
  const ctx = setupTest();

  const body = {
    messages: [
      {
        role: 'assistant',
        content: [
          {
            type: 'tool_use',
            id: 'toolu_08',
            name: 'mcp__nixie__skill_read',
            input: { name: 'tide-tables' },
          },
        ],
      },
      {
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: 'toolu_08',
            content: 'The skill tide-tables is not on your skill list.',
          },
        ],
      },
    ],
  };

  expect(() => ctx.renderReportInput(body)).toThrow('the read of the skill tide-tables returned');
});
