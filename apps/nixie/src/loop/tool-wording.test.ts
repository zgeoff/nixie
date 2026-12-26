import { expect, test } from 'bun:test';
import { listOperations } from '@heynixie/kernel';
import { buildListedNixie } from '../start/build-listed-nixie.ts';
import { ABILITIES } from './abilities.ts';
import { TOOL_WORDING } from './tool-wording.ts';

test('it words only operations that the standard distribution has, and names only such operations beside them', () => {
  const plan = buildListedNixie().plan;
  const installed = listOperations(plan.features, plan.services).map((listed) => listed.operation);

  const besides = Object.values(TOOL_WORDING).flatMap((wording) =>
    'alongside' in wording ? Object.keys(wording.alongside) : [],
  );

  expect(installed).toIncludeAllMembers([...Object.keys(TOOL_WORDING), ...besides]);
});

test('it names each memory change that a mandate can cover, whose facts it changes, and how unpinning differs', () => {
  const words = TOOL_WORDING['rules.propose-mandate'].alongside['memory.pin'];

  const names = new Set(words.match(/memory\.[a-z-]+[a-z]|isPinned/gu));

  expect([...names]).toIncludeSameMembers([
    'memory.remember',
    'memory.edit',
    'memory.retire',
    'memory.restore',
    'memory.pin',
    'memory.move-topic',
    'memory.change-owner',
    'memory.change-shared',
    'memory.change-self',
    'memory.change',
    'isPinned',
  ]);
});

test('it says that the assistant can do only what an operation of the standard distribution does', () => {
  const plan = buildListedNixie().plan;
  const installed = listOperations(plan.features, plan.services).map((listed) => listed.operation);

  expect(installed).toIncludeAllMembers(Object.keys(ABILITIES));
});

test('it says where to find the ID of a message or a tool call to forget', () => {
  const words = TOOL_WORDING['conversation.forget'].alongside;

  expect(words).toStrictEqual({
    'threads.read':
      'To find the ID of a message that shows you none, such as your own, use log_read.',
    'kernel.activity': 'To find the ID of a tool call, use actions_list.',
  });
});

test('it sends the assistant from a proposal of places to a mandate for a kind of action', () => {
  const words = TOOL_WORDING['places.propose'].alongside['rules.propose-mandate'];

  expect(words).toBe('To allow a kind of action for a while, use rules_propose_mandate.');
});
