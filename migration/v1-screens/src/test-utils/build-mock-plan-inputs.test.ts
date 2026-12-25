import { expect, test } from 'bun:test';
import { buildMockPlanInputs } from './build-mock-plan-inputs.ts';

test('#buildMockPlanInputs shows the one instance on the one screen, unless the test says otherwise', () => {
  const inputs = buildMockPlanInputs({ widget: { isRetired: true } });

  expect({
    retired: inputs.widgets.map((widget) => widget.isRetired),
    shown: inputs.source.records.get(9),
    instances: inputs.widgets[0]?.instances.map((instance) => instance.instanceID),
  }).toStrictEqual({
    retired: [true],
    shown: { payload: { instance: 'jetty', until: null } },
    instances: ['jetty'],
  });
});
