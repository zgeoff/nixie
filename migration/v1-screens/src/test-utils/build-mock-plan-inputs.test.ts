import { expect, test } from 'bun:test';
import { buildMockPlanInputs } from './build-mock-plan-inputs.ts';

test('#buildMockPlanInputs holds one widget with one instance, unless the test says otherwise', () => {
  const inputs = buildMockPlanInputs({ widget: { isRetired: true } });

  expect({
    retired: inputs.widgets.map((widget) => widget.isRetired),
    instances: inputs.widgets[0]?.instances.map((instance) => instance.instanceID),
    screenNames: inputs.source.screenNames,
    packages: inputs.packages,
  }).toStrictEqual({ retired: [true], instances: ['jetty'], screenNames: [], packages: [] });
});
