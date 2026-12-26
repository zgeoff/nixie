import type { WaitBreak } from '@heynixie/threads';

export interface BrokenWaitWords {
  // The trigger's ID as the thread's model writes it.
  readonly triggerID: string;
  readonly on: string;
  readonly reason: Exclude<WaitBreak, 'forgotten'>;
}

const REASONS: Readonly<Record<BrokenWaitWords['reason'], string>> = {
  match:
    'what it asks for no longer fits. It goes on by itself if that fits again. To go on sooner, set a new trigger.',
  'source-gone':
    'nothing in nixie has offered that for a while. It goes on by itself when that is back.',
  refused:
    'this thread could not take the last thing that came. It still waits if more can come. If nothing more can, set a new trigger.',
  missed:
    'the one thing it waited for came while you might not hear it. Set a new trigger if you still need one.',
};

// Tells a thread why its wait does not fire now, and what becomes of the wait.
export function renderBrokenWait(broken: BrokenWaitWords): string {
  return `Your trigger ${broken.triggerID} for ${broken.on} is in trouble, because ${REASONS[broken.reason]}`;
}
