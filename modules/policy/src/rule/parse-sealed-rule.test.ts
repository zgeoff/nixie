import { expect, test } from 'bun:test';
import { hasRetiredEffect, parseSealedRule } from './parse-sealed-rule';

test('it catches a retired effect in either part of a rule before approval', () => {
  expect(hasRetiredEffect({ outcome: 'ask', effects: ['note'] })).toBe(true);
  expect(hasRetiredEffect({ outcome: 'ask', except: [{ effects: ['note'] }] })).toBe(true);
  expect(hasRetiredEffect({ outcome: 'ask', note: 'Read a note.' })).toBe(false);
});

test('it reads a previously sealed rule with the retired note effect', () => {
  expect(parseSealedRule({ outcome: 'allow', effects: ['note'] })).toStrictEqual({
    outcome: 'allow',
    effects: ['note'],
  });
});

test.each([
  ['the retired field definitions', { outcome: 'allow', definitions: ['inbox-triage'] }],
  ['the retired field jobs', { outcome: 'allow', jobs: ['inbox-triage'] }],
  ['the retired context job', { outcome: 'allow', contexts: ['job'] }],
  [
    'the retired condition variable definition',
    { outcome: 'allow', cel: 'definition == "inbox-triage"', note: 'Triage only.' },
  ],
])('it reads a sealed body that holds %s as no rule', (_title, body) => {
  expect(parseSealedRule(body)).toBeNull();
});

test('it reads a sealed body in the current names as its rule', () => {
  expect(
    parseSealedRule({
      outcome: 'allow',
      tasks: ['inbox-triage'],
      except: [{ destinations: ['sam@example.org'] }],
      cel: 'task == "inbox-triage"',
      note: 'Triage only.',
    }),
  ).toStrictEqual({
    outcome: 'allow',
    tasks: ['inbox-triage'],
    except: [{ destinations: ['sam@example.org'] }],
    cel: 'task == "inbox-triage"',
    note: 'Triage only.',
  });
});
