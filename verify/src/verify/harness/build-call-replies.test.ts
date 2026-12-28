import { expect, test } from 'bun:test';
import { buildCallReplies } from './build-call-replies.ts';
import { buildScriptedBody } from './test-utils/build-scripted-body.ts';
import { getReplyContent } from './test-utils/get-reply-content.ts';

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
