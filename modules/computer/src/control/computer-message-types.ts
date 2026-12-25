import { field } from '@heynixie/kernel';
import { threads } from '@heynixie/threads';
import { z } from 'zod';

// ownerName is the user's name at the start of a sentence.
const ownerName = z.string();

// The agent takes 'events' for news, which starts no turn even when the message wakes the thread.
const WORK_ELEMENT = 'computer';

const watched = threads.messages.type({
  isForThread: true,
  pickShownAs: () => WORK_ELEMENT,
  value: z.object({ ownerName, isWatched: z.boolean() }),
  formatWords: (shown) =>
    `${shown.ownerName} ${shown.isWatched ? 'opened' : 'closed'} the live view of your computer.`,
});

const takenOver = threads.messages.type({
  isForThread: true,
  pickShownAs: () => 'events',
  value: z.object({ ownerName }),
  formatWords: (shown) =>
    `${shown.ownerName} took over the computer. You can still read pages, take pictures and read files. Your clicks, typing and commands wait until it comes back.`,
});

const handedBack = threads.messages.type({
  isForThread: true,
  pickShownAs: () => WORK_ELEMENT,
  value: z.object({
    ownerName,
    how: z.enum(['handed-back', 'taken-back', 'closed', 'idle', 'lost']),
    seconds: z.int(),
    hasRestarted: z.boolean(),

    // the sites shown meanwhile, and the tabs that are open
    sites: field.outsideText().optional(),
    tabs: field.outsideText().optional(),

    // the window in front, and what it shows
    front: z.string().optional(),
    text: field.outsideText().optional(),
  }),
  formatWords: (shown) => {
    const duration = formatDuration(Number(shown.seconds));

    const first = {
      'handed-back': `${shown.ownerName} handed the computer back after ${duration}.`,
      'taken-back': `You took the computer back after ${duration}.`,
      closed: `${shown.ownerName} closed the page that held the computer, so it came back to you after ${duration}.`,
      idle: `The computer came back to you after ${duration}, because nobody used it.`,
      lost: 'The computer came back to you when nixie restarted, and its tabs are closed.',
    }[shown.how];

    return [
      first,
      ...(shown.hasRestarted
        ? ['The browser restarted meanwhile, so its earlier tabs are gone.']
        : []),
      ...(shown.sites === undefined ? [] : [`Sites: ${shown.sites}`]),
      ...(shown.tabs === undefined ? [] : [`Tabs: ${shown.tabs}`]),
      ...(shown.front === undefined ? [] : [`In front: ${shown.front}`]),
      ...(shown.text === undefined ? [] : [shown.text]),
    ].join('\n');
  },
});

const askLapsed = threads.messages.type({
  isForThread: true,
  pickShownAs: () => WORK_ELEMENT,
  value: z.object({ minutes: z.int() }),
  formatWords: (shown) =>
    `Nobody took over the computer in the ${String(shown.minutes)} min since you asked, so the ask is gone.`,
});

// What a thread hears of the desktop, by the name each is delivered under.
export const COMPUTER_MESSAGE_TYPES = { watched, takenOver, handedBack, askLapsed } as const;

function formatDuration(seconds: number): string {
  return seconds < 60 ? `${String(seconds)} sec` : `${String(Math.round(seconds / 60))} min`;
}
