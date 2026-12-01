import { onTestFinished } from 'bun:test';
import { startTestAPI } from '@heynixie/api/test-utils';
import { fillComputerLists } from '../computer/fill-computer-lists';
import { fillInboxKinds } from '../feature/fill-inbox-kinds';

// Starts the API of a nixie whose config has a computer section: the computer's inbox kinds and
// tool shapes fill the core lists, and the API reports the computer as on. The lists empty when the
// test ends.
export function startTestComputer() {
  onTestFinished(() => {
    fillComputerLists({});
    fillInboxKinds({});
  });

  fillComputerLists({ computer: {} });
  fillInboxKinds({ computer: {} });

  return startTestAPI(undefined, { features: ['computer'] });
}
