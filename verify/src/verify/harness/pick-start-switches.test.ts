import { expect, test } from 'bun:test';
import { pickStartSwitches } from './pick-start-switches.ts';

test.each([
  [{}, { hasCode: false, hasDrawing: false, hasBackups: false }],
  [{ NIXIE_VERIFY_DRAW: '0' }, { hasCode: false, hasDrawing: false, hasBackups: false }],
  [{ NIXIE_VERIFY_DRAW: '1' }, { hasCode: false, hasDrawing: true, hasBackups: false }],
  [{ NIXIE_VERIFY_CODE: '1' }, { hasCode: true, hasDrawing: false, hasBackups: false }],
  [{ NIXIE_VERIFY_BACKUPS: '1' }, { hasCode: false, hasDrawing: false, hasBackups: true }],
  [
    { NIXIE_VERIFY_CODE: '1', NIXIE_VERIFY_DRAW: '1' },
    { hasCode: true, hasDrawing: true, hasBackups: false },
  ],
])('it turns on what the variables %j ask for', (env, switches) => {
  expect(pickStartSwitches(env)).toStrictEqual(switches);
});
