import { expect, test } from 'bun:test';
import { buildMockRuledAction } from '../test-utils/build-mock-ruled-action.ts';
import type { RuleBody } from '../types.ts';
import { collectRefusedPlaces } from './collect-refused-places.ts';
import type { RefusedPlaces } from './collect-refused-places.ts';

test.each<[string, Omit<RuleBody, 'name' | 'ruling'>, RefusedPlaces, string[]?]>([
  [
    'a listed address that a deny writes in capitals',
    { impact: { destinations: [{ kind: 'address', in: ['SAM@Shop.example'] }] } },
    { kinds: [], lines: [{ place: 'address sam@shop.example', tools: null }] },
  ],
  [
    'a listed address on a list that a deny names',
    { impact: { destinations: [{ kind: 'address', in: ['@blocked'] }] } },
    { kinds: [], lines: [{ place: 'address kim@shop.example', tools: null }] },
  ],
  [
    'a listed site under a site that a deny names',
    { impact: { destinations: [{ kind: 'host', in: ['seeds.test'] }] } },
    { kinds: [], lines: [{ place: 'host www.seeds.test', tools: null }] },
  ],
  [
    'every site once, and no listed site beside it',
    { impact: { destinations: [{ kind: 'host' }, { kind: 'origin' }] } },
    { kinds: [{ place: 'site', tools: null }], lines: [] },
  ],
  [
    'every address for a deny of *',
    { impact: { destinations: [{ kind: 'address', in: ['*'] }] } },
    { kinds: [{ place: 'address', tools: null }], lines: [] },
  ],
  [
    'a kind that the task lists no place of',
    { impact: { destinations: [{ kind: 'room' }] } },
    { kinds: [{ place: 'room', tools: null }], lines: [] },
  ],
  [
    'only the listed places outside the exception of a deny',
    {
      impact: { destinations: [{ kind: 'address' }] },
      except: [{ impact: { destinations: [{ kind: 'address', in: ['kim@shop.example'] }] } }],
    },
    { kinds: [], lines: [{ place: 'address sam@shop.example', tools: null }] },
  ],
  [
    'nothing for a deny of places that the task does not list',
    { impact: { destinations: [{ kind: 'address', in: ['ines@shop.example'] }] } },
    { kinds: [], lines: [] },
  ],
  [
    'nothing for a deny of tools that the task lacks',
    { effects: ['wallet.pay'], impact: { destinations: [{ kind: 'address' }] } },
    { kinds: [], lines: [] },
  ],
  [
    'only a possible refusal for a deny that ends some day',
    { impact: { destinations: [{ kind: 'address' }] }, expiresAtMs: 9_000_000_000_000 },
    { kinds: [], lines: [] },
    ['notebook.write'],
  ],
  [
    'nothing for a deny that also reads the price',
    { impact: { destinations: [{ kind: 'address' }], price: { over: 5 } } },
    { kinds: [], lines: [] },
  ],
])('it names %s', (_title, fields, refused, mayRefuse = []) => {
  const collected = collectRefusedPlaces({
    rules: [{ name: 'no', ruling: 'deny', ...fields }],
    actions: [buildMockRuledAction()],
    places: [
      { line: 'address sam@shop.example', place: { kind: 'address', id: 'sam@shop.example' } },
      {
        line: 'address kim@shop.example',
        place: {
          kind: 'address',
          id: 'kim@shop.example',
          lists: [{ name: '@blocked', sinceSeq: 4 }],
        },
      },
      { line: 'host www.seeds.test', place: { kind: 'host', id: 'www.seeds.test' } },
    ],
  });

  expect(collected).toStrictEqual({ ...refused, mayRefuse });
});

test.each<{
  title: string;
  fields: Pick<RuleBody, 'effects' | 'expiresAtMs'>;
  mayRefuse: string[];
}>([
  {
    title: 'only one effect is denied',
    fields: { effects: ['page.send'] },
    mayRefuse: ['page.click'],
  },
  { title: 'the deny ends later', fields: { expiresAtMs: 11 }, mayRefuse: ['page.click'] },
  { title: 'the deny has ended', fields: { expiresAtMs: 10 }, mayRefuse: [] },
])('it reports possible refusals separately when $title', (row) => {
  const collected = collectRefusedPlaces({
    rules: [
      {
        name: 'no posting',
        ruling: 'deny',
        ...row.fields,
        impact: { destinations: [{ kind: 'host', in: ['pond.test'] }] },
      },
    ],
    actions: [
      buildMockRuledAction({
        operation: 'page.click',
        effects: ['page.fetch', 'page.send'],
        atMs: 10,
      }),
    ],
    places: [{ line: 'host pond.test', place: { kind: 'host', id: 'pond.test' } }],
  });

  expect(collected).toStrictEqual({ kinds: [], lines: [], mayRefuse: row.mayRefuse });
});

test.each([
  ['lee*', '*@example.org', ['notebook.write']],
  ['LEE*@*', '*@example.org', ['notebook.write']],
  ['*@EXAMPLE.ORG', 'lee*@*', ['notebook.write']],
  ['l*e*@*', '*x@example.org', ['notebook.write']],
  ['lee*@*', 'sam*@example.org', []],
  ['lee*@outside.*', '*@example.*', []],
  ['lee*@*', '*@excepted.org', []],
])('it checks whether denying %s can stop a tool granted %s', (denied, granted, mayRefuse) => {
  const collected = collectRefusedPlaces({
    rules: [
      {
        name: 'blocked',
        ruling: 'deny',
        effects: ['notebook.write'],
        impact: { destinations: [{ kind: 'address', in: [denied] }] },
        except: [{ impact: { destinations: [{ kind: 'address', in: ['lee*@excepted.org'] }] } }],
      },
    ],
    actions: [
      buildMockRuledAction(),
      buildMockRuledAction({ operation: 'notebook.read', effects: ['notebook.read'] }),
    ],
    places: [{ line: `address ${granted}`, place: { kind: 'address', id: granted } }],
  });

  expect(collected).toStrictEqual({ kinds: [], lines: [], mayRefuse });
});

test.each([
  ['LEE@EXAMPLE.ORG', ['notebook.write']],
  ['lee*@EXAMPLE.ORG', ['notebook.write']],
  ['lee*@outside.test', []],
  ['@blocked', ['notebook.write']],
  ['@excepted', []],
  ['excepted-*@example.org', []],
  ['lee@outside.test', []],
  ['excepted@example.org', []],
])('it checks whether the deny of %s can stop a call inside a wildcard', (id, mayRefuse) => {
  const collected = collectRefusedPlaces({
    rules: [
      {
        name: 'blocked',
        ruling: 'deny',
        impact: { destinations: [{ kind: 'address', in: [id] }] },
        except: [
          {
            impact: {
              destinations: [{ kind: 'address', in: ['excepted*@example.org', '@excepted'] }],
            },
          },
        ],
      },
    ],
    actions: [buildMockRuledAction()],
    places: [{ line: 'address *@example.org', place: { kind: 'address', id: '*@example.org' } }],
  });

  expect(collected).toStrictEqual({ kinds: [], lines: [], mayRefuse });
});

test.each([
  ['room', 'notebook.write'],
  ['address', 'wallet.pay'],
])('it ignores a list deny for an unrelated %s or tool %s', (kind, effect) => {
  const collected = collectRefusedPlaces({
    rules: [
      {
        name: 'blocked',
        ruling: 'deny',
        effects: [effect],
        impact: { destinations: [{ kind, in: ['@blocked'] }] },
      },
    ],
    actions: [buildMockRuledAction()],
    places: [{ line: 'address *@example.org', place: { kind: 'address', id: '*@example.org' } }],
  });

  expect(collected).toStrictEqual({ kinds: [], lines: [], mayRefuse: [] });
});

test.each([
  ['@blocked', ['notebook.write']],
  ['@unrelated', []],
])('it checks whether an unreadable %s can affect a listed address', (name, mayRefuse) => {
  const collected = collectRefusedPlaces({
    rules: [
      {
        name: 'blocked',
        ruling: 'deny',
        impact: { destinations: [{ kind: 'address', in: ['@blocked'] }] },
      },
    ],
    actions: [buildMockRuledAction()],
    places: [
      {
        line: 'address sam@example.org',
        place: { kind: 'address', id: 'sam@example.org', lists: [{ name, sinceSeq: null }] },
      },
    ],
  });

  expect(collected).toStrictEqual({ kinds: [], lines: [], mayRefuse });
});

test('it names no place for an ask', () => {
  const collected = collectRefusedPlaces({
    rules: [{ name: 'ask', ruling: 'ask', impact: { destinations: [{ kind: 'address' }] } }],
    actions: [buildMockRuledAction()],
    places: [
      { line: 'address sam@shop.example', place: { kind: 'address', id: 'sam@shop.example' } },
    ],
  });

  expect(collected).toStrictEqual({ kinds: [], lines: [], mayRefuse: [] });
});

test('it names the tools that a deny refuses, when the task has others that it lets in', () => {
  const places = [
    { line: 'host bank.test', place: { kind: 'host', id: 'bank.test' } },
    { line: 'address sam@shop.example', place: { kind: 'address', id: 'sam@shop.example' } },
  ];

  const collected = collectRefusedPlaces({
    rules: [
      {
        name: 'no clicks',
        ruling: 'deny',
        effects: ['web.click'],
        impact: { destinations: [{ kind: 'host', in: ['bank.test'] }] },
      },
      {
        name: 'no opening of addresses',
        ruling: 'deny',
        effects: ['web.open'],
        impact: { destinations: [{ kind: 'address' }] },
      },
    ],
    actions: [
      buildMockRuledAction({ operation: 'web.open', effects: ['web.open'] }),
      buildMockRuledAction({ operation: 'web.click', effects: ['web.click'] }),
    ],
    places,
  });

  expect(collected).toStrictEqual({
    mayRefuse: [],
    kinds: [{ place: 'address', tools: ['web.open'] }],
    lines: [{ place: 'host bank.test', tools: ['web.click'] }],
  });
});
