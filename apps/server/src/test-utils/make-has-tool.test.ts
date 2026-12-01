import { expect, test } from 'bun:test';
import { makeHasTool } from './make-has-tool';

test.each([
  { offers: 'the tool', body: { tools: [{ name: 'mcp__nixie__gmail_send' }] }, expected: true },
  { offers: 'other tools', body: { tools: [{ name: 'StructuredOutput' }] }, expected: false },
  {
    offers: 'the tool as a deferred tool',
    body: {
      tools: [],
      messages: [
        {
          role: 'system',
          content: [
            {
              type: 'text',
              text: 'The following deferred tools are now available via ToolSearch. x:\nmcp__nixie__gmail_send\n',
            },
          ],
        },
      ],
    },
    expected: true,
  },
  { offers: 'no tools', body: {}, expected: false },
])('it answers $expected for a request that offers $offers', (row) => {
  const hasSend = makeHasTool('mcp__nixie__gmail_send');

  expect(hasSend(row.body)).toBe(row.expected);
});
