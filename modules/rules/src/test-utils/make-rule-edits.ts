import type { MatchFields, RuleBody, RuledAction, RuledPlace } from '../types.ts';
import { buildMockRuledAction } from './build-mock-ruled-action.ts';

type Destinations = NonNullable<NonNullable<MatchFields['impact']>['destinations']>;

type PlaceEntry = Exclude<Destinations, 'none'>[number];

const EFFECTS = ['mail.send', 'mail.read', 'files.delete'];
const PATTERNS = [...EFFECTS, 'mail.*'];

const NAMES = {
  host: ['shop.example', 'www.shop.example', '*.shop.example', '@known'],
  address: ['robin@post.example', 'sam@post.example', '*@post.example', '@known'],
  origin: ['http://shop.example:8080'],
} as const;

const THINGS = ['acc1', 'acc2'];
const RULINGS = ['allow', 'allow', 'ask', 'deny'] as const;

const PLACES: readonly RuledPlace[] = [
  { kind: 'host', id: 'shop.example', lists: [{ name: '@known', sinceSeq: 0 }] },
  { kind: 'host', id: 'www.shop.example', lists: [] },
  { kind: 'host', id: 'other.example', lists: [{ name: '@known', sinceSeq: null }] },
  { kind: 'origin', id: 'http://shop.example:8080', lists: [], hostLists: [] },
  { kind: 'address', id: 'robin@post.example', lists: [{ name: '@known', sinceSeq: 0 }] },
  { kind: 'address', id: 'kim@other.example', lists: [] },
  { kind: 'payment-frame', id: 'https://pay.example' },
];

export interface RuleEdit {
  readonly before: RuleBody;
  readonly after: RuleBody;
}

// Draws random rules, edits and actions from a seed, so a failure names a case that can be run again.
// Half of the edits take or add one value, so many of them are narrowings.
export function makeRuleEdits(seed: number) {
  const draw = makeDraw(seed);
  const pick = <Item>(items: readonly Item[]): Item => draw.pick(items);

  const pickSome = <Item>(items: readonly Item[]): Item[] => {
    const some = items.filter(() => draw.isHit(0.4));

    return some.length === 0 ? [pick(items)] : some;
  };

  const drawEntry = (): PlaceEntry => {
    const kind = pick(['host', 'host', 'address', 'address', 'origin'] as const);

    return draw.isHit(0.2) ? { kind } : { kind, in: pickSome(NAMES[kind]) };
  };

  const drawFields = (): MatchFields => ({
    ...(draw.isHit(0.3) ? { effects: pickSome(PATTERNS) } : {}),
    ...(draw.isHit(0.6)
      ? {
          impact: {
            destinations: draw.isHit(0.1) ? 'none' : drawMany(drawEntry, 3, 1),
            ...(draw.isHit(0.1) ? { price: { atMost: 20 } } : {}),
          },
        }
      : {}),
    ...(draw.isHit(0.3)
      ? {
          uses: drawMany(
            () => ({
              type: pick(['desk.account', 'desk.key']),
              ...(draw.isHit(0.2) ? {} : { in: pickSome(THINGS) }),
            }),
            2,
            2,
          ),
        }
      : {}),
    ...(draw.isHit(0.1) ? { actors: ['assistant'] } : {}),
  });

  const drawMany = <Item>(drawOne: () => Item, most: number, least = 0): Item[] =>
    Array.from({ length: least + draw.below(most - least + 1) }, () => drawOne());

  const drawRule = (): RuleBody => ({
    name: 'edited',
    ruling: pick(RULINGS),
    ...drawFields(),
    ...(draw.isHit(0.2)
      ? { except: [{ effects: [pick(PATTERNS)] }, ...drawMany(drawBlock, 1)] }
      : {}),
    ...(draw.isHit(0.1) ? { expiresAtMs: pick([500, 1500]) } : {}),
  });

  const drawBlock = (): MatchFields => ({ effects: [pick(PATTERNS)], ...drawFields() });

  const takeOne = <Item>(items: readonly Item[]): Item[] => {
    const at = draw.below(items.length);

    return items.length < 2 ? [...items] : items.filter((_item, index) => index !== at);
  };

  const changeValues = <Item>(items: readonly Item[], add: () => Item): Item[] =>
    draw.isHit(0.7) ? takeOne(items) : [...items, add()];

  const changeListed = <Entry extends { readonly in?: string[] | undefined }>(
    entry: Entry,
    names: readonly string[],
  ): Entry =>
    entry.in === undefined ? entry : { ...entry, in: changeValues(entry.in, () => pick(names)) };

  // One part of the rule taken away or added, as a person edits a rule.
  const drawStep = (rule: RuleBody): RuleBody => {
    const destinations = rule.impact?.destinations;
    const uses = rule.uses;

    const steps: RuleBody[] = [
      { ...rule, except: [...(rule.except ?? []), drawBlock()] },
      { ...rule, ruling: pick(RULINGS) },
      { ...rule, expiresAtMs: pick([500, 1500]) },
      ...(rule.except === undefined || rule.except.length < 2
        ? [withoutBlocks(rule)]
        : [{ ...rule, except: takeOne(rule.except) }]),
      ...(rule.effects === undefined
        ? []
        : [{ ...rule, effects: changeValues(rule.effects, () => pick(PATTERNS)) }]),
      ...(uses === undefined
        ? []
        : [
            ...drawMany(
              () => ({ ...rule, uses: changeValues(uses, () => ({ type: 'desk.key' })) }),
              3,
              3,
            ),
            {
              ...rule,
              uses: uses.map((entry) => changeListed(entry, THINGS)),
            },
          ]),
      ...(destinations === undefined || destinations === 'none'
        ? []
        : [
            ...drawMany(
              () => ({
                ...rule,
                impact: { ...rule.impact, destinations: changeValues(destinations, drawEntry) },
              }),
              6,
              6,
            ),
            {
              ...rule,
              impact: {
                ...rule.impact,
                destinations: destinations.map((entry) => {
                  const names = entry.kind === 'address' ? NAMES.address : NAMES.host;

                  return changeListed(entry, names);
                }),
              },
            },
          ]),
    ];

    return pick(steps);
  };

  return {
    drawRule,
    drawEdit: (): RuleEdit => {
      const before = drawRule();
      const stepped = draw.isHit(0.5) ? drawStep(before) : drawStep(drawStep(before));

      return { before, after: draw.isHit(0.2) ? drawRule() : stepped };
    },
    drawAction: (): RuledAction =>
      buildMockRuledAction({
        effects: pickSome(EFFECTS),
        actorID: pick(['assistant', 'another']),
        atMs: 1000,
        impact: {
          changesData: true,
          undoable: false,
          widensAccess: false,
          destinations: drawMany(() => pick(PLACES), 2),
          contacts: draw.isHit(0.2)
            ? 'any'
            : drawMany(() => pick(PLACES.filter((place) => isSite(place))), 2),
          uses: drawMany(
            () => ({ type: pick(['desk.account', 'desk.key']), id: pick([...THINGS, null]) }),
            2,
          ),
          ...(draw.isHit(0.5) ? { price: pick([10, 30, null]) } : {}),
        },
      }),
  };
}

// mulberry32, a small seeded generator.
function makeDraw(seed: number) {
  let state = seed;

  const next = (): number => {
    state = (state + 0x6d_2b_79_f5) % 2 ** 32;

    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);

    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed);

    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };

  const below = (count: number): number => Math.floor(next() * count);

  return {
    below,
    isHit: (share: number): boolean => next() < share,
    pick: <Item>(items: readonly Item[]): Item => {
      const item = items[below(items.length)];

      if (item === undefined) {
        throw new Error('there is nothing to pick from');
      }

      return item;
    },
  };
}

function withoutBlocks(rule: RuleBody): RuleBody {
  const { except: _except, ...rest } = rule;

  return rest;
}

function isSite(place: RuledPlace): boolean {
  return place.kind === 'host' || place.kind === 'origin';
}
