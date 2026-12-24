import { expect, test } from 'bun:test';
import { pickHoldText } from './pick-hold-text.ts';

test.each([
  ['nothing for a send that nothing holds', [], null],
  ['the pause', ['kernel.paused'], 'nixie is paused'],
  ['the restore', ['kernel.restored'], 'nixie was restored from a backup and waits for Robin'],
  ['a hold of a feature', ['desk.in-use'], 'something it uses is on hold'],
  ['the pause before a hold of a feature', ['desk.in-use', 'kernel.paused'], 'nixie is paused'],
])('it gives %s', (_name, reasons, text) => {
  const holds = reasons.map((reason) => ({
    subject: { type: 'desk.screen', id: 's-1' },
    reason,
    sinceMs: 1000,
  }));

  expect(pickHoldText(holds, 'Robin')).toBe(text);
});
