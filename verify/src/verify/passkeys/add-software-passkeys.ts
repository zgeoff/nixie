import { WringerError } from '@wringer/core';
import type { Driver, ServiceInstance, ServiceMethod } from '@wringer/core';
import { ignoreRejection } from '@zgeoff/std';
import type { Page } from 'playwright-core';
import { answerFilePicker } from './answer-file-picker.ts';

// Gives each tab of the driver's browser a holder of passkeys that says yes to every sheet, as a
// person with a finger on it does. Each tab has its own, which goes when the tab closes. The browser
// also has an invented microphone, and picks an invented file where a page asks for one.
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
            startWithPasskeys(() => prepared.startService(name, parts)),
        },
      };
    },
  };
}

const INVENTED_MICROPHONE = [
  '--use-fake-device-for-media-stream',
  '--use-fake-ui-for-media-stream',
];

// The driver launches the browser itself and hands it to nobody, so the launch is wrapped for as
// long as the driver starts.
async function startWithPasskeys(start: () => Promise<ServiceInstance>): Promise<ServiceInstance> {
  const playwright = await import('playwright-core');

  const chromium = playwright.chromium;
  const launch = chromium.launch.bind(chromium);

  const adding = new Map<Page, Promise<void>>();

  chromium.launch = async (options) => {
    const browser = await launch({
      ...options,
      args: [...(options?.args ?? []), ...INVENTED_MICROPHONE],
    });

    // a reset opens a new context, so each one is watched
    browser.on('context', (context) => {
      context.on('page', (page) => {
        const added = addPasskeyHolder(page, adding);

        // the next command reports a failure, which until then has no handler
        ignoreRejection(added, 'the next command reports it');

        adding.set(page, added);

        page.on('filechooser', (chooser) => {
          ignoreRejection(answerFilePicker(chooser), 'the page then shows that it has no file');
        });

        page.once('close', () => {
          adding.delete(page);
        });
      });
    });

    return browser;
  };

  try {
    const service = await start();

    return { ...service, methods: waitForHolders(service.methods, adding) };
  } finally {
    // the library's own launch is on its class, so it shows again
    Reflect.deleteProperty(chromium, 'launch');
  }
}

// Takes the tab off the list once it has its holder. A tab that got none stays on it until it closes.
async function addPasskeyHolder(page: Page, adding: Map<Page, Promise<void>>): Promise<void> {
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
      throw new WringerError('environment', {
        message: `A tab got no software passkey holder: ${String(error)}`,
        hint: 'Run `up --restart` to start a new browser.',
      });
    }
  }

  adding.delete(page);
}

// Makes each call wait until every tab has its holder, so no page asks for a passkey before.
function waitForHolders(
  methods: ServiceInstance['methods'],
  adding: ReadonlyMap<Page, Promise<void>>,
): ServiceInstance['methods'] {
  return Object.fromEntries(
    Object.entries(methods).map(([name, run]): [string, ServiceMethod] => [
      name,
      async (args, signal) => {
        // another tab can open during the wait
        while (adding.size > 0) {
          await Promise.all(adding.values());
        }

        return run(args, signal);
      },
    ]),
  );
}
