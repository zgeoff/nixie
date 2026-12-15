import { expect, test } from 'bun:test';
import { parseSealedRule } from './parse-sealed-rule';

test.each([
  ['the retired effect note', { outcome: 'allow', effects: ['note'] }],
  ['a retired effect in an exception', { outcome: 'allow', except: [{ effects: ['note'] }] }],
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
