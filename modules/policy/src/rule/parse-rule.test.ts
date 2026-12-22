import { expect, test } from 'bun:test';
import { parseRule } from './parse-rule';

test('it reads the retired note effect in stored rules and exceptions', () => {
  const rule = parseRule({
    id: 'archive',
    outcome: 'allow',
    effects: ['note'],
    except: [{ effects: ['note'] }],
  });

  expect(rule).toStrictEqual({
    id: 'archive',
    outcome: 'allow',
    effects: ['note'],
    except: [{ effects: ['note'] }],
  });
});

test('it parses a stored rule into its form', () => {
  const rule = parseRule({ id: 'allow-reads', outcome: 'allow', effects: ['read', 'fetch'] });

  expect(rule).toStrictEqual({ id: 'allow-reads', outcome: 'allow', effects: ['fetch', 'read'] });
});

test('it refuses a stored rule with a field the format lacks', () => {
  expect(() => parseRule({ id: 'allow-reads', outcome: 'allow', effect: ['read'] })).toThrow();
});

test('it refuses a stored rule without an ID', () => {
  expect(() => parseRule({ outcome: 'allow' })).toThrow();
});

test.each([
  ['jobs', { jobs: ['inbox-triage'] }],
  ['definitions', { definitions: ['inbox-triage'] }],
])('it refuses a stored rule with the retired field %s', (_title, fields) => {
  expect(() => parseRule({ id: 'ask-triage', outcome: 'ask', ...fields })).toThrow();
});

test('it refuses a stored rule with the old context job', () => {
  expect(() => parseRule({ id: 'ask-triage', outcome: 'ask', contexts: ['job'] })).toThrow();
});

test('it reads a stored rule with tasks and except blocks into the canonical form', () => {
  const rule = parseRule({
    id: 'ask-triage',
    outcome: 'ask',
    contexts: ['task'],
    tasks: ['inbox-triage'],
    except: [{ tools: ['mail.send'] }, { effects: ['send', 'read'] }, { tools: ['mail.send'] }],
  });

  expect(rule).toStrictEqual({
    id: 'ask-triage',
    outcome: 'ask',
    contexts: ['task'],
    tasks: ['inbox-triage'],
    except: [{ effects: ['read', 'send'] }, { tools: ['mail.send'] }],
  });
});
