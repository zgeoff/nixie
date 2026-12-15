import { expect, test } from 'bun:test';
import { buildRedactedRecord } from './build-redacted-record.ts';

test('it removes the plan token from every string and replaces a run that holds it', () => {
  const token = 'sk-ant-oat-fake-plan-token';

  const redacted = buildRedactedRecord(
    {
      model: 'claude-haiku-5-5',
      tools: ['mcp__nixie__execute'],
      calls: [
        { code: `return "${token}"`, run: { kind: 'done', steps: [], result: `echo ${token}` } },
        { code: 'return 1', run: { kind: 'done', steps: [], result: 1 } },
      ],
      reply: `token ${token}`,
      outcome: 'failed',
      reason: `Error: bad header ${token}`,
      evidence: {
        requestedModel: 'claude-haiku-5-5',
        initModel: 'claude-haiku-5-5',
        apiKeySource: 'none',
        visibleTools: ['mcp__nixie__execute'],
        mcpServers: [{ name: 'nixie', status: `failed ${token}` }],
        skills: [],
        plugins: [token],
        toolUses: [],
        responseModels: [],
        usageModels: [],
        denied: [],
      },
    },
    token,
  );

  expect(redacted).toStrictEqual({
    model: 'claude-haiku-5-5',
    tools: ['mcp__nixie__execute'],
    calls: [
      {
        code: 'return "[redacted]"',
        run: { kind: 'stopped', steps: [], reason: '[redacted]: the run held the plan token' },
      },
      { code: 'return 1', run: { kind: 'done', steps: [], result: 1 } },
    ],
    reply: 'token [redacted]',
    outcome: 'failed',
    reason: 'Error: bad header [redacted]',
    evidence: {
      requestedModel: 'claude-haiku-5-5',
      initModel: 'claude-haiku-5-5',
      apiKeySource: 'none',
      visibleTools: ['mcp__nixie__execute'],
      mcpServers: [{ name: 'nixie', status: 'failed [redacted]' }],
      skills: [],
      plugins: ['[redacted]'],
      toolUses: [],
      responseModels: [],
      usageModels: [],
      denied: [],
    },
  });
});
