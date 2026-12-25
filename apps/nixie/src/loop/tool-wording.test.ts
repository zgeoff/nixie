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

test('it says that the assistant can do only what an operation of the standard distribution does', () => {
  const plan = buildListedNixie().plan;
  const installed = listOperations(plan.features, plan.services).map((listed) => listed.operation);

  expect(installed).toIncludeAllMembers(Object.keys(ABILITIES));
});
