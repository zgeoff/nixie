import type { Driver } from '@wringer/core';
import type { Page } from 'playwright-core';

// Gives each tab of the driver's browser a holder of passkeys that says yes to every sheet, as a
// person with a finger on it does. Each tab has its own, which goes when the tab closes.
export function addSoftwarePasskeys<Name extends string, Client, ConfigInput>(
  driver: Driver<Name, Client, ConfigInput>,
): Driver<Name, Client, ConfigInput> {
  return {
    ...driver,
    configure: (input) => {
      const configured = driver.configure(input);

      if (!configured.ok) {
        return configured;
      }

      const prepared = configured.prepared;

      return {
        ok: true,
        prepared: {
          ...prepared,
          startService: (name, parts) =>
            runWithPasskeyLaunch(() => prepared.startService(name, parts)),
        },
      };
    },
  };
}

// The driver launches the browser itself and hands it to nobody, so the launch is wrapped for as
// long as the driver starts.
async function runWithPasskeyLaunch<Started>(start: () => Promise<Started>): Promise<Started> {
  const playwright = await import('playwright-core');

  const chromium = playwright.chromium;
  const launch = chromium.launch.bind(chromium);

  chromium.launch = async (options) => {
    const browser = await launch(options);

    // a reset opens a new context, so each one is watched
    browser.on('context', (context) => {
      context.on('page', (page) => {
        void addPasskeyHolder(page);
      });
    });

    return browser;
  };

  try {
    return await start();
  } finally {
    chromium.launch = launch;
  }
}

async function addPasskeyHolder(page: Page): Promise<void> {
  try {
    const session = await page.context().newCDPSession(page);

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
  } catch (error) {
    // a tab that closed at once needs none
    if (!page.isClosed()) {
      process.stderr.write(`The tab got no software passkey: ${String(error)}\n`);
    }
  }
}
