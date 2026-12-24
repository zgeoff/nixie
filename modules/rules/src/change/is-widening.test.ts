import { expect, test } from 'bun:test';
import { pickRuling } from '../match/pick-ruling.ts';
import { toConditionInput } from '../policy/to-ruled-action.ts';
import { buildMockStoredRule } from '../test-utils/build-mock-stored-rule.ts';
import { makeRuleEdits } from '../test-utils/make-rule-edits.ts';
import type { RuleBody, RuledAction } from '../types.ts';
import { isWidening } from './is-widening.ts';
import type { RuleChange } from './is-widening.ts';

test.each<[string, RuleChange, boolean]>([
  [
    'a new allow',
    { kind: 'write', after: { name: 'notes', ruling: 'allow', effects: ['notebook.write'] } },
    true,
  ],
  [
    'a new ask',
    { kind: 'write', after: { name: 'notes', ruling: 'ask', effects: ['notebook.write'] } },
    false,
  ],
  [
    'a new deny',
    { kind: 'write', after: { name: 'notes', ruling: 'deny', effects: ['notebook.write'] } },
    false,
  ],
  [
    'a retired ask',
    { kind: 'retire', before: { name: 'notes', ruling: 'ask', effects: ['notebook.write'] } },
    true,
  ],
  [
    'a retired deny',
    { kind: 'retire', before: { name: 'notes', ruling: 'deny', effects: ['notebook.write'] } },
    true,
  ],
  [
    'a retired allow',
    { kind: 'retire', before: { name: 'notes', ruling: 'allow', effects: ['notebook.write'] } },
    false,
  ],
  [
    'a restored allow',
    { kind: 'restore', before: { name: 'notes', ruling: 'allow', effects: ['notebook.write'] } },
    true,
  ],
  [
    'a restored ask',
    { kind: 'restore', before: { name: 'notes', ruling: 'ask', effects: ['notebook.write'] } },
    false,
  ],
  [
    'an ask made an allow',
    {
      kind: 'edit',
      before: { name: 'notes', ruling: 'ask', effects: ['notebook.write'] },
      after: { name: 'notes', ruling: 'allow', effects: ['notebook.write'] },
    },
    true,
  ],
  [
    'a deny made an ask',
    {
      kind: 'edit',
      before: { name: 'notes', ruling: 'deny', effects: ['notebook.write'] },
      after: { name: 'notes', ruling: 'ask', effects: ['notebook.write'] },
    },
    true,
  ],
  [
    'an ask made a deny',
    {
      kind: 'edit',
      before: { name: 'notes', ruling: 'ask', effects: ['notebook.write'] },
      after: { name: 'notes', ruling: 'deny', effects: ['notebook.write'] },
    },
    false,
  ],
  [
    'an ask with a new name and note',
    {
      kind: 'edit',
      before: { name: 'notes', ruling: 'ask', effects: ['notebook.write'] },
      after: { name: 'n', ruling: 'ask', effects: ['notebook.write'], note: 'x' },
    },
    false,
  ],
  [
    'an allow that lasts longer',
    {
      kind: 'edit',
      before: { name: 'notes', ruling: 'allow', effects: ['notebook.write'], expiresAtMs: 10 },
      after: { name: 'notes', ruling: 'allow', effects: ['notebook.write'], expiresAtMs: 20 },
    },
    true,
  ],
  [
    'an allow that no longer expires',
    {
      kind: 'edit',
      before: { name: 'notes', ruling: 'allow', effects: ['notebook.write'], expiresAtMs: 10 },
      after: { name: 'notes', ruling: 'allow', effects: ['notebook.write'] },
    },
    true,
  ],
  [
    'an allow that ends sooner',
    {
      kind: 'edit',
      before: { name: 'notes', ruling: 'allow', effects: ['notebook.write'], expiresAtMs: 20 },
      after: { name: 'notes', ruling: 'allow', effects: ['notebook.write'], expiresAtMs: 10 },
    },
    false,
  ],
  [
    'an ask that now expires',
    {
      kind: 'edit',
      before: { name: 'notes', ruling: 'ask', effects: ['notebook.write'] },
      after: { name: 'notes', ruling: 'ask', effects: ['notebook.write'], expiresAtMs: 10 },
    },
    true,
  ],
  [
    'an ask that ends later',
    {
      kind: 'edit',
      before: { name: 'notes', ruling: 'ask', effects: ['notebook.write'], expiresAtMs: 10 },
      after: { name: 'notes', ruling: 'ask', effects: ['notebook.write'], expiresAtMs: 20 },
    },
    false,
  ],
  [
    'an ask with other effects',
    {
      kind: 'edit',
      before: { name: 'notes', ruling: 'ask', effects: ['notebook.write'] },
      after: { name: 'notes', ruling: 'ask', effects: ['notebook.read'] },
    },
    true,
  ],
  [
    'an allow with wider effects',
    {
      kind: 'edit',
      before: { name: 'notes', ruling: 'allow', effects: ['notebook.write'] },
      after: { name: 'notes', ruling: 'allow', effects: ['notebook.*'] },
    },
    true,
  ],
  [
    'an allow with a new match made a deny',
    {
      kind: 'edit',
      before: { name: 'notes', ruling: 'allow', effects: ['notebook.write'] },
      after: { name: 'notes', ruling: 'deny', effects: ['notebook.*'] },
    },
    false,
  ],
  [
    'an ask made a deny that expires',
    {
      kind: 'edit',
      before: { name: 'notes', ruling: 'ask', effects: ['notebook.write'] },
      after: { name: 'notes', ruling: 'deny', effects: ['notebook.write'], expiresAtMs: 10 },
    },
    true,
  ],
  [
    'an ask made a deny that ends sooner',
    {
      kind: 'edit',
      before: { name: 'notes', ruling: 'ask', effects: ['notebook.write'], expiresAtMs: 20 },
      after: { name: 'notes', ruling: 'deny', effects: ['notebook.write'], expiresAtMs: 10 },
    },
    true,
  ],
  [
    'an ask made a deny that ends later',
    {
      kind: 'edit',
      before: { name: 'notes', ruling: 'ask', effects: ['notebook.write'], expiresAtMs: 10 },
      after: { name: 'notes', ruling: 'deny', effects: ['notebook.write'], expiresAtMs: 20 },
    },
    false,
  ],
  [
    'an allow made an ask that expires',
    {
      kind: 'edit',
      before: { name: 'notes', ruling: 'allow', effects: ['notebook.write'] },
      after: { name: 'notes', ruling: 'ask', effects: ['notebook.write'], expiresAtMs: 10 },
    },
    false,
  ],
  [
    'an allow that drops a destination',
    {
      kind: 'edit',
      before: {
        name: 'mail',
        ruling: 'allow',
        impact: {
          destinations: [{ kind: 'address', in: ['robin@post.example', 'sam@post.example'] }],
        },
      },
      after: {
        name: 'mail',
        ruling: 'allow',
        impact: { destinations: [{ kind: 'address', in: ['robin@post.example'] }] },
      },
    },
    false,
  ],
  [
    'an allow that adds a destination',
    {
      kind: 'edit',
      before: {
        name: 'mail',
        ruling: 'allow',
        impact: { destinations: [{ kind: 'address', in: ['robin@post.example'] }] },
      },
      after: {
        name: 'mail',
        ruling: 'allow',
        impact: {
          destinations: [{ kind: 'address', in: ['robin@post.example', 'sam@post.example'] }],
        },
      },
    },
    true,
  ],
  [
    'an allow that drops one of its two effects',
    {
      kind: 'edit',
      before: { name: 'mail', ruling: 'allow', effects: ['mail.send', 'mail.read'] },
      after: { name: 'mail', ruling: 'allow', effects: ['mail.read'] },
    },
    false,
  ],
  [
    'an allow that drops its list of effects',
    {
      kind: 'edit',
      before: { name: 'mail', ruling: 'allow', effects: ['mail.send'] },
      after: { name: 'mail', ruling: 'allow' },
    },
    true,
  ],
  [
    'an allow that drops one of two sites',
    {
      kind: 'edit',
      before: {
        name: 'mail',
        ruling: 'allow',
        impact: {
          destinations: [
            { kind: 'host', in: ['shop.example'] },
            { kind: 'origin', in: ['http://nas.example'] },
          ],
        },
      },
      after: {
        name: 'mail',
        ruling: 'allow',
        impact: { destinations: [{ kind: 'host', in: ['shop.example'] }] },
      },
    },
    false,
  ],
  [
    'an allow that drops its only site beside a person, so no contact is held to a list',
    {
      kind: 'edit',
      before: {
        name: 'mail',
        ruling: 'allow',
        impact: { destinations: [{ kind: 'host', in: ['shop.example'] }, { kind: 'address' }] },
      },
      after: { name: 'mail', ruling: 'allow', impact: { destinations: [{ kind: 'address' }] } },
    },
    true,
  ],
  [
    'an allow that drops one of the things of a type',
    {
      kind: 'edit',
      before: {
        name: 'mail',
        ruling: 'allow',
        uses: [{ type: 'desk.account', in: ['acc1', 'acc2'] }],
      },
      after: { name: 'mail', ruling: 'allow', uses: [{ type: 'desk.account', in: ['acc1'] }] },
    },
    false,
  ],
  [
    'an allow that drops a type of thing, which it then ignores',
    {
      kind: 'edit',
      before: {
        name: 'mail',
        ruling: 'allow',
        uses: [
          { type: 'desk.account', in: ['acc1'] },
          { type: 'desk.key', in: ['key1'] },
        ],
      },
      after: { name: 'mail', ruling: 'allow', uses: [{ type: 'desk.account', in: ['acc1'] }] },
    },
    true,
  ],
  [
    'an allow that drops one entry of a type that another entry still names',
    {
      kind: 'edit',
      before: {
        name: 'mail',
        ruling: 'allow',
        uses: [
          { type: 'desk.account', in: ['acc1'] },
          { type: 'desk.account', in: ['acc2'] },
        ],
      },
      after: { name: 'mail', ruling: 'allow', uses: [{ type: 'desk.account', in: ['acc1'] }] },
    },
    false,
  ],
  [
    'an allow with a new block',
    {
      kind: 'edit',
      before: { name: 'mail', ruling: 'allow', effects: ['mail.*'] },
      after: {
        name: 'mail',
        ruling: 'allow',
        effects: ['mail.*'],
        except: [{ effects: ['mail.send'] }],
      },
    },
    false,
  ],
  [
    'an allow that loses a block',
    {
      kind: 'edit',
      before: {
        name: 'mail',
        ruling: 'allow',
        effects: ['mail.*'],
        except: [{ effects: ['mail.send'] }],
      },
      after: { name: 'mail', ruling: 'allow', effects: ['mail.*'] },
    },
    true,
  ],
  [
    'an allow with a new condition',
    {
      kind: 'edit',
      before: { name: 'mail', ruling: 'allow', effects: ['mail.*'], note: 'Small ones.' },
      after: {
        name: 'mail',
        ruling: 'allow',
        effects: ['mail.*'],
        note: 'Small ones.',
        condition: 'args.n < 3',
      },
    },
    true,
  ],
  [
    'an allow with a new check',
    {
      kind: 'edit',
      before: { name: 'mail', ruling: 'allow', effects: ['mail.*'] },
      after: {
        name: 'mail',
        ruling: 'allow',
        effects: ['mail.*'],
        checks: [{ arg: 'to', op: 'eq', value: 'robin' }],
      },
    },
    true,
  ],
  [
    'an ask that adds a destination',
    {
      kind: 'edit',
      before: {
        name: 'mail',
        ruling: 'ask',
        impact: { destinations: [{ kind: 'host', in: ['shop.example'] }] },
      },
      after: {
        name: 'mail',
        ruling: 'ask',
        impact: {
          destinations: [
            { kind: 'host', in: ['shop.example', 'pay.example'] },
            { kind: 'address' },
          ],
        },
      },
    },
    false,
  ],
  [
    'an ask that drops a destination',
    {
      kind: 'edit',
      before: {
        name: 'mail',
        ruling: 'ask',
        impact: { destinations: [{ kind: 'host', in: ['shop.example', 'pay.example'] }] },
      },
      after: {
        name: 'mail',
        ruling: 'ask',
        impact: { destinations: [{ kind: 'host', in: ['shop.example'] }] },
      },
    },
    true,
  ],
  [
    'a deny that gains its first list of effects',
    {
      kind: 'edit',
      before: { name: 'mail', ruling: 'deny' },
      after: { name: 'mail', ruling: 'deny', effects: ['mail.send'] },
    },
    true,
  ],
  [
    'a deny that adds a type of thing',
    {
      kind: 'edit',
      before: { name: 'mail', ruling: 'deny', uses: [{ type: 'desk.account', in: ['acc1'] }] },
      after: {
        name: 'mail',
        ruling: 'deny',
        uses: [{ type: 'desk.account', in: ['acc1'] }, { type: 'desk.key' }],
      },
    },
    false,
  ],
  [
    'an ask that loses a block',
    {
      kind: 'edit',
      before: {
        name: 'mail',
        ruling: 'ask',
        effects: ['mail.*'],
        except: [{ effects: ['mail.send'] }],
      },
      after: { name: 'mail', ruling: 'ask', effects: ['mail.*'] },
    },
    false,
  ],
  [
    'an ask with a new block',
    {
      kind: 'edit',
      before: { name: 'mail', ruling: 'ask', effects: ['mail.*'] },
      after: {
        name: 'mail',
        ruling: 'ask',
        effects: ['mail.*'],
        except: [{ effects: ['mail.send'] }],
      },
    },
    true,
  ],
  [
    'an allow that drops an effect and lasts longer',
    {
      kind: 'edit',
      before: {
        name: 'mail',
        ruling: 'allow',
        effects: ['mail.send', 'mail.read'],
        expiresAtMs: 10,
      },
      after: { name: 'mail', ruling: 'allow', effects: ['mail.read'], expiresAtMs: 20 },
    },
    true,
  ],
])('it reads %s as widening: %p', (_title, change, expected) => {
  expect(isWidening(change)).toBe(expected);
});

// A test here leaves much garbage, and its memory counts until the collector runs. So each draws few
// enough cases to stay small when that is late, and together they draw 2,000.
test.each([
  20_310_303, 20_310_304, 20_310_305, 20_310_306, 20_310_307, 20_310_308, 20_310_309, 20_310_310,
  20_310_311, 20_310_312,
])(
  'it never calls an edit a narrowing that lets an action through, over random rules and actions of seed %d',
  (seed) => {
    const edits = makeRuleEdits(seed);
    const strength = { allow: 0, ask: 1, deny: 2 } as const;

    const drawn = Array.from({ length: 200 }, (_case, index) => {
      const edit = edits.drawEdit();
      const others = index % 4 === 0 ? [edits.drawRule()] : [];
      const actions = Array.from({ length: 25 }, () => edits.drawAction());

      const pick = (body: RuleBody, action: RuledAction) =>
        strength[
          pickRuling(
            [body, ...others].map((rule, at) =>
              buildMockStoredRule({ ...rule, name: `rule ${String(at)}` }),
            ),
            action,
            () => ({ condition: toConditionInput(action) }),
          ).kind
        ];

      return {
        edit,
        isNarrowing: !isWidening({ kind: 'edit', ...edit }),
        loosened: actions.filter((action) => pick(edit.after, action) < pick(edit.before, action)),
      };
    });

    const narrowings = drawn.filter((one) => one.isNarrowing);

    expect(narrowings.filter((one) => one.loosened.length > 0)).toStrictEqual([]);

    // Enough of each kind for the check above to say something.
    expect(narrowings.length).toBeGreaterThan(30);
    expect(drawn.filter((one) => one.loosened.length > 0).length).toBeGreaterThan(20);
  },
);
