import { expect, test } from 'bun:test';
import { addToolShapes } from './add-tool-shapes';

test.each([
  {
    case: 'a body that is not an object',
    api: 'anthropic-messages' as const,
    payload: 'kale',
    detail: 'the provider package built a request body that is not an object',
  },
  {
    case: 'a Messages body that lacks a tool of the input',
    api: 'anthropic-messages' as const,
    payload: { tools: [{ name: 'tool_search' }], messages: [] },
    detail: "the provider package sent no tool in the input's place 1",
  },
  {
    case: 'a Responses body that declares no loaded tool',
    api: 'openai-responses' as const,
    payload: {
      input: [
        { type: 'additional_tools', tools: [{ name: 'tool_search' }] },
        { type: 'function_call', call_id: 'call_1', arguments: '{}' },
        { type: 'function_call_output', call_id: 'call_1', output: 'beds_water' },
      ],
    },
    detail: 'the provider package declared no tool beds_water',
  },
  {
    case: 'a Responses body that lacks a call of the input',
    api: 'openai-responses' as const,
    payload: {
      input: [
        { type: 'additional_tools', tools: [{ name: 'tool_search' }, { name: 'beds_water' }] },
      ],
    },
    detail: "the provider package sent 0 calls for the input's 1",
  },
  {
    case: 'a Responses body that lacks the result that loads tools',
    api: 'openai-responses' as const,
    payload: {
      input: [
        { type: 'additional_tools', tools: [{ name: 'tool_search' }, { name: 'beds_water' }] },
        { type: 'function_call', call_id: 'call_1', arguments: '{}' },
      ],
    },
    detail: 'the provider package sent no result for call call_1|fc_1, which loads tools',
  },
])('#addToolShapes refuses $case', (row) => {
  const shapes = addToolShapes(row.api, row.payload, {
    cacheKey: 'opening-41',
    system: 'You tend the garden log.',
    tools: [
      { name: 'tool_search', description: 'Finds a tool.', inputSchema: { type: 'object' } },
      {
        name: 'beds_water',
        description: 'Waters a bed.',
        inputSchema: { type: 'object' },
        isDeferred: true,
      },
    ],
    messages: [
      { role: 'user', content: [{ type: 'text', text: 'Water bed 3.' }] },
      {
        role: 'assistant',
        content: [{ type: 'call', id: 'call_1|fc_1', name: 'tool_search', input: {} }],
        source: { provider: 'openai', api: 'openai-responses', model: 'gpt-6.2-sol' },
      },
      {
        role: 'result',
        call: 0,
        isError: false,
        content: [{ type: 'text', text: 'beds_water' }],
        loads: ['beds_water'],
      },
    ],
  });

  expect(shapes).toStrictEqual({ type: 'refused', detail: row.detail });
});
