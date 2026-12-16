import { expect, onTestFinished } from 'bun:test';
import { waitFor } from '@zgeoff/testing';

// Opens one Chrome tab for a test, closed when the test finishes, with the steps an owner takes in
// it on the web client at url.
export async function openBrowserPage(url: string, token: string) {
  const view = new Bun.WebView({ backend: 'chrome', width: 1280, height: 860 });

  onTestFinished(() => {
    view.close();
  });

  // Chrome's protocol session starts with the first navigation.
  await view.navigate('about:blank');
  await view.cdp('Network.enable');

  const readText = async (): Promise<string> => {
    const shown: unknown = await view.evaluate('document.body.innerText');

    return String(shown);
  };

  const waitForText = (text: string, timeoutMs = 15_000): Promise<string> =>
    waitFor(
      async () => {
        const shown = await readText();

        expect(shown).toInclude(text);

        return shown;
      },
      { timeoutMs, intervalMs: 100, label: text },
    );

  const waitForSelector = (selector: string): Promise<void> =>
    waitFor(
      async () => {
        const isShown: unknown = await view.evaluate(
          `document.querySelector(${JSON.stringify(selector)}) !== null`,
        );

        expect(isShown).toBe(true);
      },
      { timeoutMs: 15_000, intervalMs: 100, label: selector },
    );

  return {
    view,
    waitForText,
    waitForSelector,
    signIn: async () => {
      await view.navigate(`${url}/`);

      await waitForSelector('input[type=password]');

      await view.click('input[type=password]');
      await view.type(token);
      await view.press('Enter');

      await waitForSelector('textarea');
    },
    send: async (text: string) => {
      await view.click('textarea');
      await view.type(text);
      await view.press('Enter');
    },
    clickButton: async (label: string) => {
      const script = `(() => {
        const button = [...document.querySelectorAll('button')].find((b) => b.textContent === ${JSON.stringify(label)});
        button?.click();
        return button !== undefined;
      })()`;

      await waitFor(
        async () => {
          const isClicked: unknown = await view.evaluate(script);

          expect(isClicked).toBe(true);
        },
        { timeoutMs: 15_000, intervalMs: 100, label },
      );
    },
    setOffline: async (isOffline: boolean) => {
      await view.cdp('Network.emulateNetworkConditions', {
        offline: isOffline,
        latency: 0,
        downloadThroughput: -1,
        uploadThroughput: -1,
      });
    },
    blockLiveUpdates: async () => {
      await view.cdp('Network.setBlockedURLs', { urls: ['*/rpc/live/follow*'] });
    },
  };
}
