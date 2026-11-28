import { defineBench } from '@zgeoff/rig/bench';
import invariant from 'tiny-invariant';
import { buildCostliestCondition } from '../test-utils/build-costliest-condition';
import { evaluateCondition } from './evaluate-condition';

export default defineBench({
  name: 'evaluate the costliest condition over the largest input the limits allow',
  budget: '2s',
  setup: () => Promise.resolve(buildCostliestCondition()),
  run: (costliest) => {
    // a copy of the call, because an evaluation is kept for the call that it ran on
    const call = { ...costliest.call };

    invariant(evaluateCondition({ cel: costliest.cel, note: 'a note' }, call).kind !== 'error');
  },
});
