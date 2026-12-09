import { expect, test } from 'bun:test';
import { collectTaskRuleTakeBack } from './collect-task-rule-take-back';

test('it removes the block that names the task from an ask rule', () => {
  const writes = collectTaskRuleTakeBack({
    rules: [
      {
        hash: 'ask-hash',
        rule: {
          id: 'ask-permanent-deletes',
          outcome: 'ask',
          effects: ['delete'],
          except: [{ tasks: ['tidy-downloads'] }, { tasks: ['clear-trash'] }],
        },
      },
    ],
    taskID: 'tidy-downloads',
    addedAllows: new Map(),
  });

  expect(writes).toStrictEqual([
    {
      ruleID: 'ask-permanent-deletes',
      before: {
        id: 'ask-permanent-deletes',
        outcome: 'ask',
        effects: ['delete'],
        except: [{ tasks: ['tidy-downloads'] }, { tasks: ['clear-trash'] }],
      },
      after: { outcome: 'ask', effects: ['delete'], except: [{ tasks: ['clear-trash'] }] },
    },
  ]);
});

test('it removes a block that the owner narrowed with a tools field', () => {
  const writes = collectTaskRuleTakeBack({
    rules: [
      {
        hash: 'ask-hash',
        rule: {
          id: 'ask-permanent-deletes',
          outcome: 'ask',
          effects: ['delete'],
          except: [{ tasks: ['tidy-downloads'], tools: ['files.delete'] }],
        },
      },
    ],
    taskID: 'tidy-downloads',
    addedAllows: new Map(),
  });

  expect(writes).toStrictEqual([
    {
      ruleID: 'ask-permanent-deletes',
      before: {
        id: 'ask-permanent-deletes',
        outcome: 'ask',
        effects: ['delete'],
        except: [{ tasks: ['tidy-downloads'], tools: ['files.delete'] }],
      },
      after: { outcome: 'ask', effects: ['delete'] },
    },
  ]);
});

test('it never touches a block on an allow rule or a deny rule', () => {
  const writes = collectTaskRuleTakeBack({
    rules: [
      {
        hash: 'allow-hash',
        rule: {
          id: 'allow-deletes',
          outcome: 'allow',
          effects: ['delete'],
          except: [{ tasks: ['tidy-downloads'] }],
        },
      },
      {
        hash: 'deny-hash',
        rule: {
          id: 'deny-deletes',
          outcome: 'deny',
          effects: ['delete'],
          except: [{ tasks: ['tidy-downloads'] }],
        },
      },
    ],
    taskID: 'tidy-downloads',
    addedAllows: new Map(),
  });

  expect(writes).toStrictEqual([]);
});

test('it removes an allow rule an approval added only while it holds the hash it wrote', () => {
  const writes = collectTaskRuleTakeBack({
    rules: [
      {
        hash: 'written-hash',
        rule: {
          id: 'task-k3f9',
          outcome: 'allow',
          tasks: ['tidy-downloads'],
          tools: ['files.delete'],
        },
      },
      {
        hash: 'edited-hash',
        rule: {
          id: 'task-m2p8',
          outcome: 'allow',
          tasks: ['tidy-downloads'],
          tools: ['files.move'],
        },
      },
    ],
    taskID: 'tidy-downloads',
    addedAllows: new Map([
      ['task-k3f9', 'written-hash'],
      ['task-m2p8', 'written-hash'],
    ]),
  });

  expect(writes).toStrictEqual([
    {
      ruleID: 'task-k3f9',
      before: {
        id: 'task-k3f9',
        outcome: 'allow',
        tasks: ['tidy-downloads'],
        tools: ['files.delete'],
      },
      after: null,
    },
  ]);
});
