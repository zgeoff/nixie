import { expect, test } from 'bun:test';
import { findToolHint } from './find-tool-hint';

test.each([
  ['a phone tool', 'phone.send', 'your own number, to read and send texts.'],
  [
    'a tool that erases a text',
    'phone.forget',
    'erase a message, a note or a text for good, and finish an erase that got stuck.',
  ],
  ['a tool of a tool group with no line', 'moment.keep', null],
])('it hints %s', (_case, name, hint) => {
  expect(findToolHint(name, [], { ownerName: 'Robin', serverDescriptions: {} })).toBe(hint);
});

test.each([
  ['a description', { tracker: 'issues and releases' }, 'issues and releases'],
  ['no description', {}, null],
])('it hints an MCP tool with %s from the config', (_case, serverDescriptions, hint) => {
  expect(
    findToolHint('tracker.open', ['tracker'], { ownerName: 'Robin', serverDescriptions }),
  ).toBe(hint);
});
