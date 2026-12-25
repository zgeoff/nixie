import { expect, test } from 'bun:test';
import { buildMockDefinition } from '../test-utils/build-mock-definition.ts';
import { pickMergedDefinition } from './pick-merged-definition.ts';

test('it takes only the parts that the change names, and keeps what came meanwhile', () => {
  const now = buildMockDefinition({ report: 'none', places: ['host now.example'] });

  const merged = pickMergedDefinition(now, {
    fields: ['actions', 'turns'],
    definition: buildMockDefinition({
      actions: [{ name: 'shed.sow', source: 'nixie' }],
      limits: { turns: 60, dollars: 9, uses: {} },
      onlyUses: [{ type: 'mail.account', in: ['quay'] }],
      places: ['host old.example'],
    }),
  });

  expect(merged).toStrictEqual({
    ...now,
    actions: [{ name: 'shed.sow', source: 'nixie' }],
    limits: { ...now.limits, turns: 60 },
    onlyUses: [{ type: 'mail.account', in: ['quay'] }],
  });
});
