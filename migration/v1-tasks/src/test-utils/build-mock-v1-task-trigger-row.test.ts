import { expect, test } from 'bun:test';
import { buildMockV1TaskTriggerRow } from './build-mock-v1-task-trigger-row';

test('it builds an armed daily digest schedule with the given fields in place', () => {
  expect(buildMockV1TaskTriggerRow({ hold_slot: 5 })).toStrictEqual({
    definition_id: 'digest',
    definition_hash: 'h1',
    trigger: '{"schedule":{"every":"day","at":"07:30","zone":"UTC","catchUp":"once"}}',
    after: 0,
    hold_slot: 5,
  });
});
