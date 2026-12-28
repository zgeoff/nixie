import { expect, test } from 'bun:test';
import { buildCallReplies } from './build-call-replies.ts';
import { buildScriptedBody } from './test-utils/build-scripted-body.ts';
import { getReplyContent } from './test-utils/get-reply-content.ts';

test('it takes the newest skill change from a bare list', () => {
  const body = buildScriptedBody([
    {
      name: 'skills_notices',
      input: {},
      result: '[{"name":"Tea","changeID":"new"},{"name":"Tea","changeID":"old"}]',
    },
  ]);

  const [reply] = buildCallReplies({
    calls: [
      {
        name: 'open',
        input: { changeID: { from: 'skills_notices', where: { name: 'Tea' }, field: 'changeID' } },
      },
    ],
  });

  expect(getReplyContent(reply, body)).toStrictEqual({ name: 'open', input: { changeID: 'new' } });
});

test.each([
  ['images_list', {}, 'images', [{ name: 'Tea' }, 'imageID', 'new', 'old', 'new']],
  ['moments_find', {}, 'moments', [{ title: 'Tea' }, 'momentID', 'new', 'old', 'new']],
  [
    'moments_find',
    { query: 'Tea' },
    'moments',
    [{ title: 'Tea' }, 'momentID', 'old', 'new', 'new'],
  ],
  ['calls_list', {}, 'calls', [{ startedBy: 'user' }, 'callID', 'new', 'old', 'new']],
  ['notebook_versions', { noteID: 'note' }, 'versions', [{ actorID: 'you' }, 'version', 3, 2, 3]],
  ['notebook_list', {}, 'notes', [{ title: 'Tea' }, 'noteID', 'new', 'old', 'new']],
  [
    'notebook_list',
    { order: 'oldest' },
    'notes',
    [{ title: 'Tea' }, 'noteID', 'old', 'new', 'new'],
  ],
  [
    'log_read',
    { newestFirst: true },
    'entries',
    [{ who: 'user' }, 'messageID', 'new', 'old', 'new'],
  ],
  ['log_read', {}, 'entries', [{ who: 'user' }, 'messageID', 'old', 'new', 'new']],
  ['log_read', { query: 'Tea' }, 'entries', [{ who: 'user' }, 'messageID', 'new', 'old', 'new']],
  ['instructions_versions', {}, 'versions', [{ actorID: 'you' }, 'version', 2, 3, 3]],
  ['tasks_list', {}, 'tasks', [{ name: 'Tea' }, 'taskID', 'old', 'new', 'new']],
  ['coding_list', {}, 'sessions', [{ name: 'Tea' }, 'codingID', 'new', 'old', 'new']],
  ['gmail_search', {}, 'messages', [{ subject: 'Tea' }, 'messageID', 'new', 'old', 'new']],
  ['mail_list', {}, 'mails', [{ subject: 'Tea' }, 'mailID', 'new', 'old', 'new']],
  ['memory_notices', {}, 'notices', [{ actorID: 'you' }, 'noticeID', 'new', 'old', 'new']],
  ['results_read', {}, 'results', [{ name: 'Tea' }, 'actionID', 'new', 'old', 'new']],
  ['tasks_notices', {}, 'notices', [{ name: 'Tea' }, 'changeID', 'new', 'old', 'new']],
  ['tasks_runs', {}, 'runs', [{ taskID: 'tea' }, 'runID', 'new', 'old', 'new']],
  ['texts_list', {}, 'texts', [{ from: 'Tea' }, 'textID', 'new', 'old', 'new']],
  ['fields_list', {}, 'fields', [{ name: 'Tea' }, 'fieldID', 'old', 'new', 'new']],
] as const)('it takes the newest match from %s with input %j', (from, input, key, values) => {
  const [where, field, first, last, expected] = values;

  const result = JSON.stringify({
    [key]: [
      { ...where, [field]: first },
      { ...where, [field]: last },
    ],
  });

  const body = buildScriptedBody([{ name: from, input, result }]);

  const [reply] = buildCallReplies({
    calls: [{ name: 'open', input: { value: { from, where, field } } }],
  });

  expect(getReplyContent(reply, body)).toStrictEqual({
    name: 'open',
    input: { value: expected },
  });
});

test.each([
  { input: {}, result: '[]' },
  { input: {}, result: 'Refused' },
  { input: {}, result: '[{"name":"West","fieldID":"fld_2"}]' },
  { input: { after: 3 }, result: '{"fields":[]}' },
  { input: { after: 2, tag: 'park' }, result: '{"fields":[]}' },
  { input: { after: 2 }, result: 'Refused' },
])('it discards a stale field after %j', (row) => {
  const body = buildScriptedBody([
    {
      name: 'fields_list',
      input: {},
      result: '{"fields":[{"name":"East","fieldID":"fld_1"}],"next":2}',
    },
    { name: 'fields_list', input: row.input, result: row.result },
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

test.each([
  {
    pages: [
      {
        input: {},
        result:
          '{"reminders":[{"name":"Tea","reminderID":"new"},{"name":"Tea","reminderID":"old"}],"next":null}',
      },
    ],
    expected: 'new',
  },
  {
    pages: [
      { input: {}, result: '{"reminders":[{"name":"Tea","reminderID":"new"}],"next":7}' },
      {
        input: { after: 7 },
        result: '{"reminders":[{"name":"Tea","reminderID":"old"}],"next":null}',
      },
    ],
    expected: 'new',
  },
  {
    pages: [
      { input: {}, result: '{"reminders":[{"name":"Coffee","reminderID":"new"}],"next":7}' },
      {
        input: { after: 7 },
        result: '{"reminders":[{"name":"Tea","reminderID":"old"}],"next":null}',
      },
    ],
    expected: 'old',
  },
])('it takes the newest Tea reminder from %j', (row) => {
  const body = buildScriptedBody(row.pages.map((page) => ({ name: 'reminders_list', ...page })));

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

  expect(getReplyContent(reply, body)).toStrictEqual({
    name: 'reminders_cancel',
    input: { reminderID: row.expected },
  });
});

test('it keeps an item from the preceding page of the same list', () => {
  const body = buildScriptedBody([
    {
      name: 'fields_list',
      input: {},
      result: '{"fields":[{"name":"East","fieldID":"fld_1"}],"next":2}',
    },
    { name: 'fields_list', input: { after: 2 }, result: '{"fields":[],"next":null}' },
  ]);

  const [reply] = buildCallReplies({
    calls: [
      {
        name: 'kites_fly',
        input: { fieldID: { from: 'fields_list', where: { name: 'East' }, field: 'fieldID' } },
      },
    ],
  });

  expect(getReplyContent(reply, body)).toStrictEqual({
    name: 'kites_fly',
    input: { fieldID: 'fld_1' },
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
