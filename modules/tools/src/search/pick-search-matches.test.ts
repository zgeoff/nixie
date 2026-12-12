import { expect, test } from 'bun:test';
import { pickSearchMatches } from './pick-search-matches';

test.each<{ row: string; query: string; limit: number; expected: string[] }>([
  {
    row: 'a word of the name, ranked above a word of the description',
    query: 'send an email',
    limit: 5,
    expected: ['mcp__nixie__mail_send', 'mcp__nixie__mail_search'],
  },
  {
    row: 'a word of the hint',
    query: 'invitations',
    limit: 5,
    expected: ['mcp__nixie__calendar_add'],
  },
  {
    row: 'an argument name in camel case',
    query: 'starts',
    limit: 5,
    expected: ['mcp__nixie__calendar_add'],
  },
  {
    row: 'one score kept in list order',
    query: 'mail',
    limit: 5,
    expected: ['mcp__nixie__mail_send', 'mcp__nixie__mail_search'],
  },
  {
    row: 'a limit below the matches',
    query: 'mail',
    limit: 1,
    expected: ['mcp__nixie__mail_send'],
  },
  {
    row: 'a query word that a word of the text starts with',
    query: 'emails',
    limit: 5,
    expected: ['mcp__nixie__mail_send', 'mcp__nixie__mail_search'],
  },
  {
    row: 'a query word that starts with a word of the name',
    query: 'writes',
    limit: 5,
    expected: ['mcp__nixie__note_write'],
  },
  { row: 'no word that matches', query: 'water the beans', limit: 5, expected: [] },
  {
    row: 'no word that starts with the query word, though a word holds it',
    query: 'ater',
    limit: 5,
    expected: [],
  },
  {
    row: 'no word of the name that starts with the query word, though one holds it',
    query: 'rite',
    limit: 5,
    expected: [],
  },
  { row: 'only skipped words', query: 'the of and', limit: 5, expected: [] },
])('it finds tools by $row', (testCase) => {
  const tools = [
    {
      name: 'mcp__nixie__mail_send',
      description: 'Sends an email to one person on the allowed list.',
      argumentNames: ['to', 'subject', 'body'],
      hint: null,
    },
    {
      name: 'mcp__nixie__calendar_add',
      description: 'Adds an event to the calendar.',
      argumentNames: ['title', 'startsAt'],
      hint: 'Calendar events and invitations',
    },
    {
      name: 'mcp__nixie__mail_search',
      description: 'Searches the email inbox for messages.',
      argumentNames: ['query'],
      hint: null,
    },
    {
      name: 'mcp__nixie__tide_read',
      description: 'Reads the tide table for a harbour pier.',
      argumentNames: ['pier'],
      hint: null,
    },
    {
      name: 'mcp__nixie__note_write',
      description: 'Keeps a note to read later.',
      argumentNames: ['text'],
      hint: null,
    },
  ];

  expect(pickSearchMatches(testCase.query, tools, testCase.limit)).toStrictEqual(testCase.expected);
});
