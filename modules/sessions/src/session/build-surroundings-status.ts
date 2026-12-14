import { readSurroundings } from '@heynixie/tasks/inbox';
import { capitalizeFirst } from '@heynixie/wire/text';
import type { SessionTurn } from '../turn/run-planned-turn';
import type { StatusEntry } from './build-status-registry';

export function buildSurroundingsStatus(turn: SessionTurn): StatusEntry {
  return {
    name: 'surroundings',
    read: async () => {
      // A change after the step took its inbox still has its own wake.
      const through = Math.max(turn.input.startSequence, turn.input.inbox.at(-1)?.sequence ?? 0);

      const choice = await readSurroundings(turn.run.context.log, through);

      const name = capitalizeFirst(turn.run.messaging.ownerName);

      return {
        value: choice.version,
        text: choice.hasCompany ? `${name} has company.` : '“I have company” is off.',
      };
    },
  };
}
