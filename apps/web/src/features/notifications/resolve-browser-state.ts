import type { BrowserPush, BrowserState, PushRegistration } from './types.ts';

// Whether notifications reach this browser. A registration that it holds goes to nixie again, so the
// page never says "on" while nixie has nowhere to send them, such as after a sign-out. One made with
// another key gets no push from this nixie, so the browser drops it.
export async function resolveBrowserState(
  push: BrowserPush,
  publicKey: string,
  writeRegistration: (registration: PushRegistration) => Promise<unknown>,
): Promise<BrowserState> {
  const held = await push.readHeld();

  if (held.kind !== 'held') {
    return held.kind;
  }

  if (held.publicKey !== null && held.publicKey !== publicKey) {
    await push.unregister();

    return 'off';
  }

  try {
    await writeRegistration(held.registration);
  } catch {
    return 'off';
  }

  return 'on';
}
