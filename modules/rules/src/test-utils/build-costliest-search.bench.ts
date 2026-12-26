import { defineBench } from '@zgeoff/rig/bench';
import invariant from 'tiny-invariant';
import { pickRuling } from '../match/pick-ruling.ts';
import { toConditionInput } from '../policy/to-ruled-action.ts';
import { buildCostliestSearch } from './build-costliest-search.ts';

export default defineBench({
  name: 'decide one action on a rule that searches the longest text for the longest literal',
  budget: '1s',
  setup: () => Promise.resolve(buildCostliestSearch()),
  run: (costliest) => {
    // a new input for each decision, because an evaluation is kept for the input that it ran on
    const condition = toConditionInput(costliest.action);
    const ruling = pickRuling([costliest.rule], costliest.action, () => ({ condition }));

    invariant(ruling.held?.by === 'no-rule', 'the search ran to its end and found nothing');
  },
});
