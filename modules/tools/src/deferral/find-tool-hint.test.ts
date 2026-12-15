import { expect, test } from 'bun:test';
import { findToolHint } from './find-tool-hint';

test.each([
  ['a phone tool', 'phone.send', 'your own number, to read and send texts.'],
  ['the connection list', 'connection.list', "Robin's Gmail, Calendar and Drive."],
  [
    'a tool that erases a text',
    'phone.forget',
    'erase a message, a note or a text for good, and finish an erase that got stuck.',
  ],
  [
    'a tool that a placement line covers',
    'moment.keep',
    'keep a stretch of the conversation as a moment, to read its exact words later.',
  ],
  [
    'the tool that starts a task',
    'task.start',
    'start a task for work that should run on its own, and manage your tasks.',
  ],
  ['the model choices', 'model.list', 'choose a task model or an image profile.'],
  ['a tool that sits in no group', 'unlisted.tool', null],
])('it hints %s', (_case, name, hint) => {
  expect(
    findToolHint(name, [], { ownerName: 'Robin', featureGroups: [], serverDescriptions: {} }),
  ).toBe(hint);
});

test.each([
  ['a description', { tracker: 'issues and releases' }, 'issues and releases'],
  ['no description', {}, null],
])('it hints an MCP tool with %s from the config', (_case, serverDescriptions, hint) => {
  expect(
    findToolHint('tracker.open', ['tracker'], {
      ownerName: 'Robin',
      featureGroups: [],
      serverDescriptions,
    }),
  ).toBe(hint);
});

test('it hints no description for an undescribed MCP server named like an inherited object member', () => {
  expect(
    findToolHint('constructor.run', ['constructor'], {
      ownerName: 'Robin',
      featureGroups: [],
      serverDescriptions: {},
    }),
  ).toBeNull();
});

test('it matches only the groups supplied by the calling endpoint', () => {
  const ordinary = { ownerName: 'Robin', featureGroups: [], serverDescriptions: {} };

  const configured = {
    ...ordinary,
    featureGroups: [{ id: 'shelf', names: ['shelf.'], buildText: () => 'library books.' }],
  };

  expect(
    [configured, ordinary, configured].map((context) => findToolHint('shelf.read', [], context)),
  ).toStrictEqual(['library books.', null, 'library books.']);
});
