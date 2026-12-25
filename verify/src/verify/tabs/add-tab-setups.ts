import { WringerError } from '@wringer/core';
import type { Driver, Endpoints, ServiceInstance, ServiceMethod } from '@wringer/core';
import { ignoreRejection } from '@zgeoff/std';
import type { CDPSession, Page } from 'playwright-core';

// Changes how one tab behaves, through its own connection to the browser.
export type TabSetup = (session: CDPSession, endpoints: Endpoints) => Promise<void>;

// Runs each setup on each tab of the driver's browser before a command reaches the tab.
export function addTabSetups<Name extends string, Client, ConfigInput>(
  driver: Driver<Name, Client, ConfigInput>,
  setups: readonly TabSetup[],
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
            startWithSetups(
              () => prepared.startService(name, parts),
              async (session) => {
                for (const setUp of setups) {
                  await setUp(session, parts.endpoints);
                }
              },
            ),
        },
      };
    },
  };
}

type SessionSetup = (session: CDPSession) => Promise<void>;

// The driver launches the browser itself and hands it to nobody, so the launch is wrapped for as
// long as the driver starts.
async function startWithSetups(
  start: () => Promise<ServiceInstance>,
  setUp: SessionSetup,
): Promise<ServiceInstance> {
  const playwright = await import('playwright-core');

  const chromium = playwright.chromium;
  const launch = chromium.launch.bind(chromium);

  const waiting = new Map<Page, Promise<void>>();

  chromium.launch = async (options) => {
    const browser = await launch(options);

    // a reset opens a new context, so each one is watched
    browser.on('context', (context) => {
      context.on('page', (page) => {
        const added = setUpTab(page, setUp, waiting);

        // the next command reports a failure, which until then has no handler
        ignoreRejection(added, 'the next command reports it');

        waiting.set(page, added);

        page.once('close', () => {
          waiting.delete(page);
        });
      });
    });

    return browser;
  };

  try {
    const service = await start();

    return { ...service, methods: waitForTabs(service.methods, waiting) };
  } finally {
    // the library's own launch is on its class, so it shows again
    Reflect.deleteProperty(chromium, 'launch');
  }
}

// Takes the tab off the list once it is set up. A tab that failed stays on it until it closes.
async function setUpTab(
  page: Page,
  setUp: SessionSetup,
  waiting: Map<Page, Promise<void>>,
): Promise<void> {
  try {
    const session = await page.context().newCDPSession(page);

    await setUp(session);
  } catch (error) {
    // a tab that closed at once needs nothing
    if (!page.isClosed()) {
      throw new WringerError('environment', {
        message: `A tab could not be set up for a check: ${String(error)}`,
        hint: 'Run `up --restart` to start a new browser.',
      });
    }
  }

  waiting.delete(page);
}

// Makes each call wait until every tab is set up, so no page asks for a passkey or leaves for Google
// before.
function waitForTabs(
  methods: ServiceInstance['methods'],
  waiting: ReadonlyMap<Page, Promise<void>>,
): ServiceInstance['methods'] {
  return Object.fromEntries(
    Object.entries(methods).map(([name, run]): [string, ServiceMethod] => [
      name,
      async (args, signal) => {
        // another tab can open during the wait
        while (waiting.size > 0) {
          await Promise.all(waiting.values());
        }

        return run(args, signal);
      },
    ]),
  );
}
