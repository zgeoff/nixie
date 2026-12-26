import { expect, onTestFinished, test } from 'bun:test';
import { runPrompt } from './run-prompt.ts';

// The page's press that is still active, as a browser reports it.
function setupTest() {
  const press = { isActive: true };

  Object.defineProperty(globalThis.navigator, 'userActivation', {
    configurable: true,
    value: press,
  });

  onTestFinished(() => {
    Reflect.deleteProperty(globalThis.navigator, 'userActivation');
  });

  return { press };
}

test.each([
  { name: 'NotAllowedError', isActive: true, end: 'cancelled' },
  { name: 'NotAllowedError', isActive: false, end: 'needs-press' },
  { name: 'AbortError', isActive: true, end: 'cancelled' },
  { name: 'SecurityError', isActive: true, end: 'failed' },
])('it ends as $end on $name with an active press: $isActive', async (row) => {
  const ctx = setupTest();

  ctx.press.isActive = row.isActive;

  const ended = await runPrompt(() => Promise.reject(new DOMException('no', row.name)));

  expect(ended.kind).toBe(row.end);
});

test('it answers what the passkey gave', async () => {
  setupTest();

  const answered = {
    kind: 'answered',
    response: { id: 'fern' },
    credentialID: 'fern',
    derived: null,
  } as const;

  const ended = await runPrompt(() => Promise.resolve(answered));

  expect(ended).toStrictEqual(answered);
});
