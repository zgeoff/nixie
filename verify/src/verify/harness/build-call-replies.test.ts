import { expect, test } from 'bun:test';
import { buildCallReplies } from './build-call-replies.ts';
import { buildScriptedBody } from './test-utils/build-scripted-body.ts';
import { getReplyContent } from './test-utils/get-reply-content.ts';

test('it rejects two different matches, and says to match one item with where', () => {
  const body = buildScriptedBody([
    {
      name: 'reminders_list',
      input: {},
      result: '{"reminders":[{"name":"Tea","reminderID":"1"},{"name":"Tea","reminderID":"2"}]}',
    },
  ]);

  const [reply] = buildCallReplies({
    calls: [
      {
        name: 'reminders_cancel',
        input: {
          reminderID: { from: 'reminders_list', where: { name: 'Tea' }, field: 'reminderID' },
        },
      },
    ],
  });

  expect(() => getReplyContent(reply, body)).toThrow('so match one item with where');
});

test('it rejects an item that only an earlier result of the same call lists', () => {
  const body = buildScriptedBody([
    { name: 'fields_list', input: {}, result: '[{"name":"East","fieldID":"fld_1"}]' },
    { name: 'fields_list', input: {}, result: '[{"name":"West","fieldID":"fld_2"}]' },
  ]);

  const [reply] = buildCallReplies({
    calls: [
      {
        name: 'kites_fly',
        input: { fieldID: { from: 'fields_list', where: { name: 'East' }, field: 'fieldID' } },
      },
    ],
  });

  expect(() => getReplyContent(reply, body)).toThrow('no result of fields_list holds fieldID');
});

test('it takes the item that the latest search lists over one that an earlier call found by the same words', () => {
  const body = buildScriptedBody([
    {
      name: 'memory_recall',
      input: { topic: 'Garden' },
      result: '{"lines":[{"itemID":"mem_1","topic":"Garden"}]}',
    },
    {
      name: 'memory_recall',
      input: { query: 'greenhouse' },
      result: '{"items":[{"itemID":"mem_2","topic":"Garden"}]}',
    },
  ]);

  const [reply] = buildCallReplies({
    calls: [
      {
        name: 'memory_edit',
        input: { itemID: { from: 'memory_recall', where: { topic: 'Garden' }, field: 'itemID' } },
      },
    ],
  });

  expect(getReplyContent(reply, body)).toStrictEqual({
    name: 'memory_edit',
    input: { itemID: 'mem_2' },
  });
});

test('it rejects a field whose value the result changed from the one that where names', () => {
  const body = buildScriptedBody([
    { name: 'notebook_read', input: { part: 'all' }, result: '{"noteID":"nte_1","part":1}' },
  ]);

  const [reply] = buildCallReplies({
    calls: [
      {
        name: 'notebook_read',
        input: { part: { from: 'notebook_read', where: { part: 'all' }, field: 'part' } },
      },
    ],
  });

  expect(() => getReplyContent(reply, body)).toThrow('no result of notebook_read holds part');
});

test('it takes a value that every match of an unordered list shares', () => {
  const body = buildScriptedBody([
    {
      name: 'fields_list',
      input: {},
      result:
        '{"fields":[{"name":"Tea","farmID":"frm_1"},{"name":"Tea","farmID":"frm_1"},{"name":"Oats","farmID":"frm_2"}]}',
    },
  ]);

  const [reply] = buildCallReplies({
    calls: [
      {
        name: 'open',
        input: { farmID: { from: 'fields_list', where: { name: 'Tea' }, field: 'farmID' } },
      },
    ],
  });

  expect(getReplyContent(reply, body)).toStrictEqual({ name: 'open', input: { farmID: 'frm_1' } });
});

test('it rejects different matches from two lists of one result', () => {
  const body = buildScriptedBody([
    {
      name: 'wallet_read',
      input: {},
      result:
        '{"purchases":[{"shop":"Tea","purchaseID":"new"}],"repeating":[{"shop":"Tea","purchaseID":"old"}]}',
    },
  ]);

  const [reply] = buildCallReplies({
    calls: [
      {
        name: 'wallet_cancel',
        input: {
          purchaseID: { from: 'wallet_read', where: { shop: 'Tea' }, field: 'purchaseID' },
        },
      },
    ],
  });

  expect(() => getReplyContent(reply, body)).toThrow('wallet_read holds more than one purchaseID');
});

test('it takes the ID of an opened note over the IDs of the notes it links to', () => {
  const body = buildScriptedBody([
    {
      name: 'notebook_read',
      input: { noteID: 'nte_1' },
      result: '{"noteID":"nte_1","linksTo":[{"noteID":"nte_2"},{"noteID":"nte_3"}]}',
    },
  ]);

  const [reply] = buildCallReplies({
    calls: [
      { name: 'notebook_edit', input: { noteID: { from: 'notebook_read', field: 'noteID' } } },
    ],
  });

  expect(getReplyContent(reply, body)).toStrictEqual({
    name: 'notebook_edit',
    input: { noteID: 'nte_1' },
  });
});

test('it discards a successful result when the next error has no content', () => {
  const [reply] = buildCallReplies({
    calls: [{ name: 'kites_fly', input: { kiteID: { from: 'kites_add', field: 'kiteID' } } }],
  });

  const body = {
    messages: [
      {
        role: 'assistant',
        content: [{ type: 'tool_use', id: 'first', name: 'kites_add', input: {} }],
      },
      {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: 'first', content: '{"kiteID":"kte_1"}' }],
      },
      {
        role: 'assistant',
        content: [{ type: 'tool_use', id: 'second', name: 'kites_add', input: {} }],
      },
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'second', is_error: true }] },
    ],
  };

  expect(() => getReplyContent(reply, body)).toThrow('no result of kites_add holds kiteID');
});

test('it rejects an error result even when its JSON names an item', () => {
  const [reply] = buildCallReplies({
    calls: [{ name: 'kites_fly', input: { kiteID: { from: 'kites_add', field: 'kiteID' } } }],
  });

  const body = {
    messages: [
      {
        role: 'assistant',
        content: [{ type: 'tool_use', id: 'add', name: 'kites_add', input: {} }],
      },
      {
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: 'add',
            is_error: true,
            content: '{"kiteID":"kte_1"}',
          },
        ],
      },
    ],
  } as const;

  expect(() => getReplyContent(reply, body)).toThrow('no result of kites_add holds kiteID');
});

test.each([
  { input: { name: 'Blue' }, result: '{"kiteID":"kte_2","name":"Blue"}' },
  { input: {}, result: '{"kiteID":"kte_2"}' },
])('it selects the earlier add by input after %j', (row) => {
  const body = buildScriptedBody([
    { name: 'kites_add', input: { name: 'Red' }, result: '{"kiteID":"kte_1","name":"Red"}' },
    { name: 'kites_add', input: row.input, result: row.result },
  ]);

  const [reply] = buildCallReplies({
    calls: [
      {
        name: 'kites_fly',
        input: { kiteID: { from: 'kites_add', where: { name: 'Red' }, field: 'kiteID' } },
      },
    ],
  });

  expect(getReplyContent(reply, body)).toStrictEqual({
    name: 'kites_fly',
    input: { kiteID: 'kte_1' },
  });
});

test('it rejects the first Red ID after a refused Red add and a successful Blue add', () => {
  const body = buildScriptedBody([
    { name: 'kites_add', input: { name: 'Red' }, result: '{"kiteID":"kte_1","name":"Red"}' },
    { name: 'kites_add', input: { name: 'Red' }, result: 'Refused' },
    { name: 'kites_add', input: { name: 'Blue' }, result: '{"kiteID":"kte_2","name":"Blue"}' },
  ]);

  const [reply] = buildCallReplies({
    calls: [
      {
        name: 'kites_fly',
        input: { kiteID: { from: 'kites_add', where: { name: 'Red' }, field: 'kiteID' } },
      },
    ],
  });

  expect(() => getReplyContent(reply, body)).toThrow('no result of kites_add holds kiteID');
});

test('it discards an older output match when the same query returns another kite', () => {
  const body = buildScriptedBody([
    { name: 'kites_find', input: {}, result: '{"kiteID":"kte_1","name":"Red"}' },
    { name: 'kites_find', input: {}, result: '{"kiteID":"kte_2","name":"Blue"}' },
  ]);

  const [reply] = buildCallReplies({
    calls: [
      {
        name: 'kites_fly',
        input: { kiteID: { from: 'kites_find', where: { name: 'Red' }, field: 'kiteID' } },
      },
    ],
  });

  expect(() => getReplyContent(reply, body)).toThrow('no result of kites_find holds kiteID');
});

test('it makes each call in order', () => {
  const replies = buildCallReplies({
    calls: [
      { name: 'kites_add', input: { name: 'Red' } },
      { name: 'kites_add', input: { name: 'Blue' } },
    ],
  });

  expect(replies.map((reply) => getReplyContent(reply, {}))).toStrictEqual([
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
    calls: [
      {
        name: 'kites_fly',
        input: {
          fieldID: { from: 'fields_list', where: { name: 'North' }, field: 'fieldID' },
          kites: [{ id: { from: 'kites_add', where: { name: 'Red' }, field: 'kiteID' } }],
        },
      },
    ],
  });

  expect(getReplyContent(replies[0], body)).toStrictEqual({
    name: 'kites_fly',
    input: { fieldID: 'fld_1', kites: [{ id: 'kte_1' }] },
  });
});

test('it finds an item in a list that a result holds under a name', () => {
  const body = buildScriptedBody([
    {
      name: 'fields_find',
      input: {},
      result:
        '{"fields":[{"fieldID":"fld_1","name":"North"},{"fieldID":"fld_2","name":"South"}],"next":null}',
    },
  ]);

  const replies = buildCallReplies({
    calls: [
      {
        name: 'kites_fly',
        input: { fieldID: { from: 'fields_find', where: { name: 'North' }, field: 'fieldID' } },
      },
    ],
  });

  expect(getReplyContent(replies[0], body)).toStrictEqual({
    name: 'kites_fly',
    input: { fieldID: 'fld_1' },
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
    calls: [
      {
        name: 'kites_fly',
        input: { fieldID: { from: 'fields_list', where: { name: 'North' }, field: 'fieldID' } },
      },
    ],
  });

  expect(getReplyContent(replies[0], body)).toStrictEqual({
    name: 'kites_fly',
    input: { fieldID: 'fld_1' },
  });
});

test.each(['Refused', '{"color":"green"}'])(
  'it rejects an ID found only in the call input when the result is %s',
  (result) => {
    const body = buildScriptedBody([{ name: 'kites_read', input: { kiteID: 'kte_1' }, result }]);

    const replies = buildCallReplies({
      calls: [{ name: 'kites_fly', input: { kiteID: { from: 'kites_read', field: 'kiteID' } } }],
    });

    expect(() => getReplyContent(replies[0], body)).toThrow('no result of kites_read holds kiteID');
  },
);

test('it fails a call whose earlier result is missing', () => {
  const replies = buildCallReplies({
    calls: [{ name: 'kites_fly', input: { kiteID: { from: 'kites_add', field: 'kiteID' } } }],
  });

  expect(() => getReplyContent(replies[0], {})).toThrow();
});
