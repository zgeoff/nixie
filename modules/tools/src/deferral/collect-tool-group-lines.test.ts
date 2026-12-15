import { expect, test } from 'bun:test';
import { collectToolGroupLines } from './collect-tool-group-lines';

test('it gives one line for each feature whose tools are in the list, in the order of the prompt', () => {
  expect(
    collectToolGroupLines(
      [
        'prompt.read',
        'forget.list_stuck',
        'place.list',
        'tracker.open',
        'image.draw',
        'coding.start',
        'device.show',
        'gmail.read',
        'phone.send',
        'mail.send',
        'code.run',
        'computer.run',
        'file.send',
      ],
      ['tracker'],
      { ownerName: 'Robin', featureGroups: [], serverDescriptions: {} },
    ).map((line) => line.id),
  ).toStrictEqual([
    'computer',
    'code',
    'mail',
    'phone',
    'google',
    'devices',
    'coding',
    'images',
    'files',
    'tracker',
    'permissions',
    'forgetting',
    'your prompts',
  ]);
});

test('it gives no line for a feature that has no tool in the list', () => {
  expect(
    collectToolGroupLines(['phone.send'], [], {
      ownerName: 'Robin',
      featureGroups: [],
      serverDescriptions: {},
    }),
  ).toStrictEqual([{ id: 'phone', text: 'your own number, to read and send texts.' }]);
});

test('it gives file.send a line of its own and no code line', () => {
  expect(
    collectToolGroupLines(['file.send'], [], {
      ownerName: 'Robin',
      featureGroups: [],
      serverDescriptions: {},
    }),
  ).toStrictEqual([{ id: 'files', text: 'show Robin a file or a picture under your reply.' }]);
});

test('it names the person in the lines that speak of them', () => {
  expect(
    collectToolGroupLines(['gmail.read', 'device.show', 'place.list'], [], {
      ownerName: 'Robin',
      featureGroups: [],
      serverDescriptions: {},
    }),
  ).toStrictEqual([
    { id: 'google', text: "Robin's Gmail, Calendar and Drive." },
    { id: 'devices', text: "Robin's screens, to show things on." },
    {
      id: 'permissions',
      text: 'ask Robin to let you do more, such as trust a website or allow a kind of action for a while.',
    },
  ]);
});

test('it counts the tools of an MCP server that has no description', () => {
  expect(
    collectToolGroupLines(['tracker.open', 'tracker.close', 'tracker.list'], ['tracker'], {
      ownerName: 'Robin',
      featureGroups: [],
      serverDescriptions: {},
    }),
  ).toStrictEqual([{ id: 'tracker', text: '3 tools' }]);
});

test('it uses the description of an MCP server from the config', () => {
  expect(
    collectToolGroupLines(['tracker.open'], ['tracker'], {
      ownerName: 'Robin',
      featureGroups: [],
      serverDescriptions: { tracker: 'issues and releases' },
    }),
  ).toStrictEqual([{ id: 'tracker', text: 'issues and releases' }]);
});

test('it puts a tool that erases for good in the forgetting group and not in its feature', () => {
  expect(
    collectToolGroupLines(['phone.forget', 'forget.message', 'notebook.forget'], [], {
      ownerName: 'Robin',
      featureGroups: [],
      serverDescriptions: {},
    }).map((line) => line.id),
  ).toStrictEqual(['forgetting']);
});

test.each([
  ['the MCP server alone', ['google.lookup'], [{ id: 'google', text: '1 tools' }]],
  [
    'the built-in group alone',
    ['gmail.read'],
    [{ id: 'google', text: "Robin's Gmail, Calendar and Drive." }],
  ],
  [
    'both',
    ['google.lookup', 'gmail.read'],
    [
      { id: 'google', text: "Robin's Gmail, Calendar and Drive." },
      { id: 'google', text: '1 tools' },
    ],
  ],
])(
  'it keeps an MCP server named like a built-in group apart from it: %s',
  (_case, names, lines) => {
    expect(
      collectToolGroupLines(names, ['google'], {
        ownerName: 'Robin',
        featureGroups: [],
        serverDescriptions: {},
      }),
    ).toStrictEqual(lines);
  },
);

test('it counts the tools of an undescribed MCP server named like an inherited object member', () => {
  expect(
    collectToolGroupLines(['constructor.run'], ['constructor'], {
      ownerName: 'Robin',
      featureGroups: [],
      serverDescriptions: {},
    }),
  ).toStrictEqual([{ id: 'constructor', text: '1 tools' }]);
});

test('it gives a line for a group that a feature on the server sets, after the built-in groups', () => {
  const lines = collectToolGroupLines(['shelf.read', 'device.show'], [], {
    ownerName: 'Robin',
    serverDescriptions: {},
    featureGroups: [{ id: 'shelf', names: ['shelf.'], buildText: () => 'the books on the shelf.' }],
  });

  expect(lines).toStrictEqual([
    { id: 'devices', text: "Robin's screens, to show things on." },
    { id: 'shelf', text: 'the books on the shelf.' },
  ]);
});
