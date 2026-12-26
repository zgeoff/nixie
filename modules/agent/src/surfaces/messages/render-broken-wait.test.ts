import { expect, test } from 'bun:test';
import { renderBrokenWait } from './render-broken-wait.ts';

test.each([
  [
    'match',
    'what it asks for no longer fits. It goes on by itself if that fits again. To go on sooner, set a new trigger.',
  ],
  [
    'source-gone',
    'nothing in nixie has offered that for a while. It goes on by itself when that is back.',
  ],
  [
    'refused',
    'this thread could not take the last thing that came. It still waits if more can come. If nothing more can, set a new trigger.',
  ],
  [
    'missed',
    'the one thing it waited for came while you might not hear it. Set a new trigger if you still need one.',
  ],
] as const)('it says why a wait marked %s does not fire, and what becomes of it', (reason, why) => {
  const text = renderBrokenWait({ triggerID: 'wai-3', on: 'mail.arrived', reason });

  expect(text).toBe(`Your trigger wai-3 for mail.arrived is in trouble, because ${why}`);
});
