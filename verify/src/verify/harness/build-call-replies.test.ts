import { expect, test } from 'bun:test';
import { buildCallReplies } from './build-call-replies.ts';
import { buildScriptedBody } from './test-utils/build-scripted-body.ts';
import { getReplyContent } from './test-utils/get-reply-content.ts';

test('it searches for each tool once, before the first call to it', () => {
  const replies = buildCallReplies({
    steps: [
      { tool: 'kites_add', input: { name: 'Red' } },
      { tool: 'kites_add', input: { name: 'Blue' } },
    ],
  });

  expect(replies.map((reply) => getReplyContent(reply, {}))).toStrictEqual([
    { name: 'tool_search', input: { query: 'kites_add' } },
    { name: 'kites_add', input: { name: 'Red' } },
    { name: 'kites_add', input: { name: 'Blue' } },
  ]);
});

test('it takes an ID from the matching item of a list, and from the matching earlier call', () => {
  const body = buildScriptedBody([
    {
      name: 'fields_list',
      input: {},
      result: '[{"fieldID":"fld_1","name":"North"},{"fieldID":"fld_2","name":"South"}]',
    },
    { name: 'kites_add', input: { name: 'Red' }, result: '{"kiteID":"kte_1"}' },
    { name: 'kites_add', input: { name: 'Blue' }, result: '{"kiteID":"kte_2"}' },
  ]);

  const replies = buildCallReplies({
    steps: [
      {
        tool: 'kites_fly',
        input: {
          fieldID: { from: 'fields_list', where: { name: 'North' }, field: 'fieldID' },
          kites: [{ id: { from: 'kites_add', where: { name: 'Red' }, field: 'kiteID' } }],
        },
      },
    ],
  });

  expect(getReplyContent(replies[1], body)).toStrictEqual({
    name: 'kites_fly',
    input: { fieldID: 'fld_1', kites: [{ id: 'kte_1' }] },
  });
});

test('it finds an item by a name that came from outside nixie', () => {
  const body = buildScriptedBody([
    {
      name: 'fields_list',
      input: {},
      result:
        '[{"fieldID":"fld_1","name":"(text from outside nixie, in the block fenced a1-1)"}]\n<tool-result source="untrusted" field="0.name" fence="a1-1">\nNorth\n</tool-result fence="a1-1">',
    },
  ]);

  const replies = buildCallReplies({
    steps: [
      {
        tool: 'kites_fly',
        input: { fieldID: { from: 'fields_list', where: { name: 'North' }, field: 'fieldID' } },
      },
    ],
  });

  expect(getReplyContent(replies[1], body)).toStrictEqual({
    name: 'kites_fly',
    input: { fieldID: 'fld_1' },
  });
});

test('it fails a call whose earlier result is missing', () => {
  const replies = buildCallReplies({
    steps: [{ tool: 'kites_fly', input: { kiteID: { from: 'kites_add', field: 'kiteID' } } }],
  });

  expect(() => getReplyContent(replies[1], {})).toThrow();
});
