import type { Driver, ServiceInstance } from '@wringer/core';

// Runs the script in each page of the driver's browser before the page's own.
export function addPageScript<Name extends string, Client, ConfigInput>(
  driver: Driver<Name, Client, ConfigInput>,
  script: string,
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
            startWithScript(() => prepared.startService(name, parts), script),
        },
      };
    },
  };
}

// The driver launches the browser itself and hands it to nobody, so the launch is wrapped for as
// long as the driver starts.
async function startWithScript(
  start: () => Promise<ServiceInstance>,
  script: string,
): Promise<ServiceInstance> {
  const playwright = await import('playwright-core');

  const chromium = playwright.chromium;
  const launch = chromium.launch.bind(chromium);

  chromium.launch = async (options) => {
    const browser = await launch(options);

    const openContext = browser.newContext.bind(browser);

    browser.newContext = async (contextOptions) => {
      const context = await openContext(contextOptions);

      await context.addInitScript(script);

      return context;
    };

    return browser;
  };

  try {
    return await start();
  } finally {
    // the library's own launch is on its class, so it shows again
    Reflect.deleteProperty(chromium, 'launch');
  }
}
