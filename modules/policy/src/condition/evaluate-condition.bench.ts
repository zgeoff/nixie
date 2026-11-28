import { defineBench } from '@zgeoff/rig/bench';
import invariant from 'tiny-invariant';
import { buildCostliestCondition } from '../test-utils/build-costliest-condition';
import { evaluateCondition } from './evaluate-condition';

export default defineBench({
  name: 'evaluate the costliest condition over the largest input the limits allow',
  budget: '30s',
  setup: () => Promise.resolve(buildCostliestCondition()),
  run: (costliest) => {
    // a copy of the call, because an evaluation is kept for the call that it ran on
    const call = { ...costliest.call };
    const result = evaluateCondition({ cel: costliest.cel, note: 'a note' }, call);

    invariant(result.kind === costliest.result.kind);
  },
});
