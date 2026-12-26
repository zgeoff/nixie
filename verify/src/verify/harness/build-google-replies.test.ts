import { expect, test } from 'bun:test';
import { buildGoogleReplies } from './build-google-replies.ts';
import { buildScriptedBody } from './test-utils/build-scripted-body.ts';
import { getReplyContent } from './test-utils/get-reply-content.ts';

test('it waits for a sender in the mail of the first account that nixie lists', () => {
  const replies = buildGoogleReplies({ gmailWatch: { from: '@marsh.example' } });

  const body = buildScriptedBody([
    {
      name: 'google_list_accounts',
      input: {},
      result: '{"accounts":[{"accountID":"gac_fern"},{"accountID":"gac_moss"}]}',
    },
  ]);

  expect(replies.map((reply) => getReplyContent(reply, body))).toStrictEqual([
    { name: 'google_list_accounts', input: {} },
    {
      name: 'triggers_set',
      input: {
        when: {
          on: 'google.mail-arrived',
          match: { accountID: 'gac_fern', from: ['@marsh.example'] },
        },
      },
    },
  ]);
});

test('it answers the first mail that the search finds', () => {
  const replies = buildGoogleReplies({
    gmailReply: { query: 'from:heron@marsh.example', text: 'See you at six.' },
  });

  const body = buildScriptedBody([
    {
      name: 'gmail_search',
      input: { query: 'from:heron@marsh.example' },
      result: '{"messages":[{"messageID":"tide-2"},{"messageID":"tide-1"}]}',
    },
  ]);

  expect(replies.map((reply) => getReplyContent(reply, body))).toStrictEqual([
    { name: 'gmail_search', input: { query: 'from:heron@marsh.example' } },
    { name: 'gmail_reply', input: { messageID: 'tide-2', text: 'See you at six.' } },
  ]);
});

test('it queues an event and a file as the script gives them', () => {
  const calendarCreate = { title: 'Seed fair', start: '2027-03-06', end: '2027-03-07' };
  const driveCreate = { name: 'Tide table', text: 'High water is at six.', as: 'text' } as const;

  expect(buildGoogleReplies({ calendarCreate, driveCreate })).toStrictEqual([
    { toolUse: { name: 'calendar_create_event', input: calendarCreate } },
    { toolUse: { name: 'drive_create', input: driveCreate } },
  ]);
});

test('it queues nothing for a script that leaves Google alone', () => {
  expect(buildGoogleReplies({})).toStrictEqual([]);
});
