import type { Threads } from '@heynixie/threads';
import type { ComputerOptions } from '../types.ts';
import type { COMPUTER_MESSAGE_TYPES } from './computer-message-types.ts';

type Deliver = Threads<typeof COMPUTER_MESSAGE_TYPES>['deliver'];

export interface HearerPlan extends Pick<ComputerOptions, 'isSiteDenied' | 'readNewsInbox'> {
  readonly deliver: Deliver;
}

// A call that ended takes no message, so its news goes on, and the thread that takes it is the one
// whose agent reads of the sites.
export function makeHearerPorts(plan: HearerPlan): Pick<HearerPlan, 'deliver' | 'isSiteDenied'> {
  const deliver: Deliver = async (wired, threadID, type, delivery) => {
    const inboxID = await plan.readNewsInbox(wired, threadID);

    return plan.deliver(wired, inboxID, type, delivery);
  };

  const readIsSiteDenied: ComputerOptions['isSiteDenied'] = async (wired, site) => {
    const threadID = await plan.readNewsInbox(wired, site.threadID);

    return plan.isSiteDenied(wired, { ...site, threadID });
  };

  return { deliver, isSiteDenied: readIsSiteDenied };
}
