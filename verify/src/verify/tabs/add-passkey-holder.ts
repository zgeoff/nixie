import type { CDPSession } from 'playwright-core';

// Gives the tab a holder of passkeys that says yes to every sheet, as a person with a finger on it
// does. Each tab has its own, which goes when the tab closes.
export async function addPasskeyHolder(session: CDPSession): Promise<void> {
  await session.send('WebAuthn.enable');

  await session.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      hasPrf: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
}
