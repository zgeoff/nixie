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
    [{ title: 'Tea' }, 'momentID', 'best', 'next', 'best'],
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
  ['actions_list', {}, 'records', [{ tool: 'tea' }, 'actionID', 'old', 'new', 'new']],
  [
    'actions_list',
    { newestFirst: true },
    'records',
    [{ tool: 'tea' }, 'actionID', 'new', 'old', 'new'],
  ],
  [
    'drive_search',
    { folderID: 'folder' },
    'files',
    [{ name: 'Tea' }, 'fileID', 'new', 'old', 'new'],
  ],
  [
    'coding_read',
    { codingID: 'cod_1', notes: {} },
    'notes',
    [{ label: 'progress' }, 'text', 'new', 'old', 'new'],
  ],
  ['log_read', { about: 'tea' }, 'entries', [{ who: 'user' }, 'messageID', 'best', 'next', 'best']],
  [
    'memory_list',
    { state: 'forgotten' },
    'items',
    [{ kind: 'forgotten' }, 'itemID', 'new', 'old', 'new'],
  ],
  ['memory_recall', {}, 'items', [{ topic: 'tea' }, 'itemID', 'new', 'old', 'new']],
  [
    'memory_recall',
    { query: 'tea' },
    'items',
    [{ topic: 'tea' }, 'itemID', 'best', 'next', 'best'],
  ],
  [
    'notebook_find',
    { query: 'tea' },
    'notes',
    [{ title: 'Tea' }, 'noteID', 'best', 'next', 'best'],
  ],
  ['places_list', {}, 'places', [{ name: 'Tea' }, 'placeID', 'old', 'new', 'new']],
  ['proposals_list', {}, 'proposals', [{ tool: 'tea' }, 'shortID', 'old', 'new', 'new']],
  ['rules_list', {}, 'mandates', [{ title: 'Tea' }, 'mandate', 'new', 'old', 'new']],
  ['rules_list', {}, 'rules', [{ name: 'Tea' }, 'rule', 'new', 'old', 'new']],
  ['screens_list_widgets', {}, 'widgets', [{ name: 'Tea' }, 'widgetID', 'new', 'old', 'new']],
  ['triggers_list', {}, 'triggers', [{ on: 'tea' }, 'triggerID', 'old', 'new', 'new']],
  ['web_search', { query: 'tea' }, 'hits', [{ title: 'Tea' }, 'linkID', 'best', 'next', 'best']],
] as const)('it takes the right match from %s with input %j', (from, input, key, values) => {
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
  ['fields_list', {}],
  ['drive_search', { query: 'tea' }],
  ['drive_search', { query: 'tea', folderID: 'folder' }],
  ['screens_list', {}],
  ['memory_list', { state: 'ending' }],
  ['memory_recall', { itemIDs: ['mem_2', 'mem_1'] }],
  ['memory_recall', { topic: 'tea' }],
])(
  'it rejects two different matches from %s with input %j, whose order says nothing',
  (from, input) => {
    const body = buildScriptedBody([
      { name: from, input, result: '{"items":[{"name":"Tea","id":"1"},{"name":"Tea","id":"2"}]}' },
    ]);

    const [reply] = buildCallReplies({
      calls: [{ name: 'open', input: { id: { from, where: { name: 'Tea' }, field: 'id' } } }],
    });

    expect(() => getReplyContent(reply, body)).toThrow(`${from} holds more than one id`);
  },
);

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

test.each([
  ['actions_list', { newestFirst: true }, [{ nextBeforeSeq: 7 }, { beforeSeq: 7 }, 'first']],
  ['actions_list', {}, [{ nextAfterSeq: 7 }, { afterSeq: 7 }, 'second']],
  ['calls_list', {}, [{ hasMore: true }, { before: 'first' }, 'first']],
  [
    'coding_read',
    { codingID: 'cod_1', notes: {} },
    [{ kind: 'notes', next: '7.1' }, { notes: { before: '7.1' } }, 'first'],
  ],
  [
    'coding_read',
    { codingID: 'cod_1', notes: { before: '9.1' } },
    [{ kind: 'notes', next: '7.1' }, { notes: { before: '7.1' } }, 'first'],
  ],
  [
    'drive_search',
    { folderID: 'folder' },
    [{ accountID: 'acc_1', next: 'p2' }, { accountID: 'acc_1', after: 'p2' }, 'first'],
  ],
  [
    'gmail_search',
    { query: 'tea' },
    [{ accountID: 'acc_1', next: 'p2' }, { accountID: 'acc_1', after: 'p2' }, 'first'],
  ],
  ['log_read', { about: 'tea' }, [{ next: '7_7' }, { after: '7_7' }, 'first']],
  ['memory_recall', {}, [{ after: '7' }, { after: '7' }, 'first']],
  ['places_list', {}, [{ nextAfter: 'plc_7' }, { after: 'plc_7' }, 'second']],
  ['tasks_runs', {}, [{ cursor: '7' }, { cursor: '7' }, 'first']],
  ['wallet_read', {}, [{ next: 'pur_7' }, { before: 'pur_7' }, 'first']],
] as const)('it takes the right match from two pages of %s with input %j', (from, input, page) => {
  const [ending, cursor, expected] = page;

  const body = buildScriptedBody([
    {
      name: from,
      input,
      result: JSON.stringify({ rows: [{ name: 'Tea', callID: 'first' }], ...ending }),
    },
    {
      name: from,
      input: { ...input, ...cursor },
      result: '{"rows":[{"name":"Tea","callID":"second"}]}',
    },
  ]);

  const [reply] = buildCallReplies({
    calls: [{ name: 'open', input: { value: { from, where: { name: 'Tea' }, field: 'callID' } } }],
  });

  expect(getReplyContent(reply, body)).toStrictEqual({ name: 'open', input: { value: expected } });
});

test('it rejects different matches from two pages of a Drive search with words', () => {
  const body = buildScriptedBody([
    {
      name: 'drive_search',
      input: { query: 'tea' },
      result: '{"accountID":"acc_1","files":[{"name":"Tea","fileID":"fil_1"}],"next":"p2"}',
    },
    {
      name: 'drive_search',
      input: { query: 'tea', accountID: 'acc_1', after: 'p2' },
      result: '{"accountID":"acc_1","files":[{"name":"Tea","fileID":"fil_2"}],"next":null}',
    },
  ]);

  const [reply] = buildCallReplies({
    calls: [
      {
        name: 'drive_read',
        input: { fileID: { from: 'drive_search', where: { name: 'Tea' }, field: 'fileID' } },
      },
    ],
  });

  expect(() => getReplyContent(reply, body)).toThrow('drive_search holds more than one fileID');
});

test('it takes the only match from two pages of a Drive search with words', () => {
  const body = buildScriptedBody([
    {
      name: 'drive_search',
      input: { query: 'tea' },
      result:
        '{"accountID":"acc_1","files":[{"name":"Cups","fileID":"fil_1"},{"name":"Tea","fileID":"fil_2"}],"next":"p2"}',
    },
    {
      name: 'drive_search',
      input: { query: 'tea', accountID: 'acc_1', after: 'p2' },
      result: '{"accountID":"acc_1","files":[{"name":"Pots","fileID":"fil_3"}],"next":null}',
    },
  ]);

  const [reply] = buildCallReplies({
    calls: [
      {
        name: 'drive_read',
        input: { fileID: { from: 'drive_search', where: { name: 'Tea' }, field: 'fileID' } },
      },
    ],
  });

  expect(getReplyContent(reply, body)).toStrictEqual({
    name: 'drive_read',
    input: { fileID: 'fil_2' },
  });
});

test.each([
  { codingID: 'cod_1', notes: {} },
  { codingID: 'cod_1', notes: { before: '6.1' } },
  { codingID: 'cod_2', notes: { before: '7.1' } },
  { codingID: 'cod_1', notes: { before: '7.1', label: 'blocked' } },
  { codingID: 'cod_1', before: '7.1', notes: {} },
])('it discards the notes of an earlier page after an unrelated read with %j', (input) => {
  const body = buildScriptedBody([
    {
      name: 'coding_read',
      input: { codingID: 'cod_1', notes: {} },
      result: '{"kind":"notes","notes":[{"label":"decision","text":"Use oak"}],"next":"7.1"}',
    },
    {
      name: 'coding_read',
      input,
      result: '{"kind":"notes","notes":[{"label":"progress","text":"Sanded"}],"next":null}',
    },
  ]);

  const [reply] = buildCallReplies({
    calls: [
      {
        name: 'coding_steer',
        input: { text: { from: 'coding_read', where: { label: 'decision' }, field: 'text' } },
      },
    ],
  });

  expect(() => getReplyContent(reply, body)).toThrow('no result of coding_read holds text');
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
