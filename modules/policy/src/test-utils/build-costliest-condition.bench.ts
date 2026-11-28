import { defineBench } from '@zgeoff/rig/bench';
import invariant from 'tiny-invariant';
import { evaluateCondition } from '../condition/evaluate-condition';
import { buildCostliestCondition } from './build-costliest-condition';

export default defineBench({
  name: 'evaluate the costliest condition over the largest input the limits allow, up to its work limit',
  budget: '30s',
  setup: () => Promise.resolve(buildCostliestCondition()),
  run: (costliest) => {
    // a copy of the call, because an evaluation is kept for the call that it ran on
    const call = { ...costliest.call };
    const result = evaluateCondition({ cel: costliest.cel, note: 'a note' }, call);

    invariant(JSON.stringify(result) === JSON.stringify(costliest.result));
  },
});
