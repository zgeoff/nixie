import { expect, test } from 'bun:test';
import type { Listing } from '@heynixie/kernel';
import { pickFunctions } from './pick-functions.ts';

function setupTest() {
  return {
    listing: (operation: string): Listing => ({
      operation,
      group: { name: 'garden', about: null },
      toolName: operation,
      description: `Does ${operation}.`,
      isFromOutside: false,
      input: { type: 'object', properties: { bed: { type: 'string' } }, required: ['bed'] },
      output: { type: 'null' },
      refusal: null,
      effects: [],
      content: null,
      pins: {},
      keepsResult: true,
    }),
  };
}

test('it gives each operation under its area and its name, in order', () => {
  const ctx = setupTest();
  const water = ctx.listing('garden.water');
  const openDoor = ctx.listing('garden.open-door');

  expect(pickFunctions([water, openDoor])).toStrictEqual({
    functions: new Map([
      ['garden.openDoor', openDoor],
      ['garden.water', water],
    ]),
    clashes: [],
  });
});

test.each([
  ['garden.open-door', 'doors_open', 'doors.open'],
  ['garden.list-all', 'garden_list_all', 'garden.listAll'],
  ['tool-shed.look-in', 'tool_shed_look_in', 'toolShed.lookIn'],
  ['garden.water', 'sprinkle', 'garden.water'],
])('it finds %s, whose tool is %s, as %s', (operation, toolName, path) => {
  const ctx = setupTest();
  const picked = pickFunctions([{ ...ctx.listing(operation), toolName }]);

  expect([...picked.functions.keys()]).toStrictEqual([path]);
});

test('it finds a tool of a connected server by its own name, whatever name nixie gives the tool', () => {
  const ctx = setupTest();

  const picked = pickFunctions([
    { ...ctx.listing('shed.open-door'), toolName: 'doors_open', isFromOutside: true },
  ]);

  expect([...picked.functions.keys()]).toStrictEqual(['shed.openDoor']);
});

test('it leaves out an operation whose name no script can write', () => {
  const ctx = setupTest();
  const rake = ctx.listing('shed.Rake.All');

  expect(pickFunctions([rake, ctx.listing('shed.2fa'), ctx.listing('shed.a..b')])).toStrictEqual({
    functions: new Map([['shed.RakeAll', rake]]),
    clashes: [],
  });
});

test('it gives neither of two operations that a script would find under one name', () => {
  const ctx = setupTest();

  const picked = pickFunctions([
    ctx.listing('garden.open-door'),
    ctx.listing('garden.openDoor'),
    ctx.listing('garden.water'),
  ]);

  expect({ functions: [...picked.functions.keys()], clashes: picked.clashes }).toStrictEqual({
    functions: ['garden.water'],
    clashes: [{ path: 'garden.openDoor', operations: ['garden.open-door', 'garden.openDoor'] }],
  });
});
