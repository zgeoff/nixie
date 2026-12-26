import { expect, test } from 'bun:test';
import { describeHandBack } from './describe-hand-back.ts';

test('it names a secure site by its host, a plain one by its whole address, and a tab with no site', () => {
  const words = describeHandBack(
    {
      kind: 'handed-back',
      origins: ['https://tide.example', 'http://reef.example'],
      tabs: [
        { tab: 't1', origin: 'http://reef.example' },
        { tab: 't2', origin: null },
      ],
      hasRestarted: false,
      front: { kind: 'browser', tab: 't2', page: 1, address: 'about:blank', title: '' },
      text: '',
      frames: [],
    },
    new Set(),
  );

  expect(words).toStrictEqual({
    hasRestarted: false,
    sites: 'tide.example, then http://reef.example',
    tabs: 't1 http://reef.example, t2 a blank page',
    front: 'browser tab t2',
  });
});

test.each([
  ['the text of the terminal', { kind: 'terminal' }, 'the terminal', 'bash$ ls'],
  [
    'the title of any other window',
    { kind: 'other', window: '0x5', title: 'Save file' },
    'another window',
    'Save file',
  ],
] as const)('it gives %s when it is in front', (_case, front, named, text) => {
  const words = describeHandBack(
    {
      kind: 'handed-back',
      origins: [],
      tabs: [],
      hasRestarted: true,
      front,
      text: 'bash$ ls',
      frames: [],
    },
    new Set(['reef.example']),
  );

  expect(words).toStrictEqual({ hasRestarted: true, front: named, text });
});

test.each([
  [
    'a tab',
    { kind: 'browser', tab: 't2', page: 1, address: 'https://REEF.example/in', title: 'Reef' },
    'browser tab t2',
    [],
  ],
  [
    'a popup',
    { kind: 'other', window: '0x5', title: 'Reef', address: 'https://reef.example/in' },
    'another window',
    [],
  ],
  [
    'a frame',
    { kind: 'browser', tab: 't1', page: 1, address: 'https://tide.example/', title: 'Tides' },
    'browser tab t1',
    ['https://tide.example', 'https://reef.example'],
  ],
] as const)(
  'it names no words and no address of a denied site in %s',
  (_case, front, named, frames) => {
    const words = describeHandBack(
      {
        kind: 'handed-back',
        origins: ['https://tide.example', 'https://reef.example'],
        tabs: [
          { tab: 't1', origin: 'https://tide.example' },
          { tab: 't2', origin: 'https://reef.example' },
        ],
        hasRestarted: false,
        front,
        text: 'what the reef says',
        frames: [...frames],
      },
      new Set(['reef.example']),
    );

    expect(words).toStrictEqual({
      hasRestarted: false,
      sites: 'tide.example, then a site that a rule denies',
      tabs: 't1 tide.example, t2 a site that a rule denies',
      front: named,
    });
  },
);

test('it says nothing of the desktop when the computer could not say', () => {
  expect(describeHandBack(null, new Set())).toStrictEqual({ hasRestarted: false });
});
