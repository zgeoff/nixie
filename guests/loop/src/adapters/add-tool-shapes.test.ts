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

// The Responses API takes a unique tool search call ID of at most 64 characters.
test.each([
  {
    case: 'call IDs whose pair IDs fit in 64 characters',
    firstID: 'call_1',
    secondID: 'call_beds0123456789beds0123456789beds0123456789beds0',
    firstPairID: 'call_1_tool_search',
    secondPairID: 'call_beds0123456789beds0123456789beds0123456789beds0_tool_search',
  },
  {
    case: '2 long call IDs that share their first 52 characters',
    firstID: 'call_beds0123456789beds0123456789beds0123456789beds0_bed3',
    secondID: 'call_beds0123456789beds0123456789beds0123456789beds0_bed4',
    firstPairID: 'call_beds0123456789beds0123456789beds01_8109b6b1d83b_tool_search',
    secondPairID: 'call_beds0123456789beds0123456789beds01_09cf7459e95c_tool_search',
  },
])('#addToolShapes gives a distinct pair ID of 64 characters or fewer to $case', (row) => {
  const shapes = addToolShapes(
    'openai-responses',
    {
      input: [
        { type: 'additional_tools', tools: [{ name: 'tool_search' }, { name: 'beds_water' }] },
        { type: 'function_call', call_id: row.firstID, arguments: '{}' },
        { type: 'function_call', call_id: row.secondID, arguments: '{}' },
        { type: 'function_call_output', call_id: row.firstID, output: 'beds_water' },
        { type: 'function_call_output', call_id: row.secondID, output: 'beds_water' },
      ],
    },
    {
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
        { role: 'user', content: [{ type: 'text', text: 'Water beds 3 and 4.' }] },
        {
          role: 'assistant',
          content: [
            { type: 'call', id: row.firstID, name: 'tool_search', input: {} },
            { type: 'call', id: row.secondID, name: 'tool_search', input: {} },
          ],
          source: { provider: 'openai', api: 'openai-responses', model: 'gpt-6.2-sol' },
        },
        {
          role: 'result',
          call: 0,
          isError: false,
          content: [{ type: 'text', text: 'beds_water' }],
          loads: ['beds_water'],
        },
        {
          role: 'result',
          call: 1,
          isError: false,
          content: [{ type: 'text', text: 'beds_water' }],
          loads: ['beds_water'],
        },
      ],
    },
  );

  expect(shapes).toStrictEqual({
    type: 'shaped',
    payload: {
      input: [
        { type: 'additional_tools', tools: [{ name: 'tool_search' }] },
        { type: 'function_call', call_id: row.firstID, arguments: '{}' },
        { type: 'function_call', call_id: row.secondID, arguments: '{}' },
        { type: 'function_call_output', call_id: row.firstID, output: 'beds_water' },
        {
          type: 'tool_search_call',
          call_id: row.firstPairID,
          execution: 'client',
          status: 'completed',
          arguments: {},
        },
        {
          type: 'tool_search_output',
          call_id: row.firstPairID,
          execution: 'client',
          status: 'completed',
          tools: [{ name: 'beds_water', defer_loading: true }],
        },
        { type: 'function_call_output', call_id: row.secondID, output: 'beds_water' },
        {
          type: 'tool_search_call',
          call_id: row.secondPairID,
          execution: 'client',
          status: 'completed',
          arguments: {},
        },
        {
          type: 'tool_search_output',
          call_id: row.secondPairID,
          execution: 'client',
          status: 'completed',
          tools: [{ name: 'beds_water', defer_loading: true }],
        },
      ],
    },
  });
});
