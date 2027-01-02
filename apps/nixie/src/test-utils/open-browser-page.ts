import { expect } from 'bun:test';
import { sessionCookieName } from '@heynixie/contract';
import { toSettledResult } from '@zgeoff/std';
import { registerTestCleanup, waitFor } from '@zgeoff/testing';

// How long one click waits for its button to sit still in view. Chrome needs 2 frames for that, so a
// try that waits longer only waits for a button that moved away.
const clickTryMs = 1000;

// Opens one Chrome tab for a test, closed when the test finishes, with the steps an owner takes in
// it on the web client at url. readCode gets a fresh code, as nixie enrol-code prints one.
export async function openBrowserPage(url: string, readCode: () => Promise<string>) {
  const view = new Bun.WebView({ backend: 'chrome', width: 1280, height: 860 });

  // A later test can get this host and port. Clear the signed-in session and the site's storage
  // after the test has finished with its tabs. The test may have closed this tab itself.
  registerTestCleanup(async () => {
    const cleaner = new Bun.WebView({ backend: 'chrome', width: 400, height: 300 });

    try {
      await cleaner.navigate('about:blank');

      await cleaner.cdp('Storage.clearDataForOrigin', {
        origin: new URL(url).origin,
        storageTypes: 'local_storage,indexeddb,cache_storage,service_workers',
      });

      await cleaner.cdp('Network.deleteCookies', { name: sessionCookieName, url });
    } finally {
      cleaner.close();
    }
  });

  registerTestCleanup(() => {
    view.close();
  });

  // Chrome's protocol session starts with the first navigation.
  await view.navigate('about:blank');
  await view.cdp('Network.enable');

  const readText = async (): Promise<string> => {
    const shown: unknown = await view.evaluate('document.body.innerText');

    return String(shown);
  };

  const waitForText = (text: string): Promise<string> =>
    waitFor(
      async () => {
        const shown = await readText();

        expect(shown).toInclude(text);

        return shown;
      },
      { label: text },
    );

  const waitForSelector = (selector: string): Promise<void> =>
    waitFor(
      async () => {
        const isShown: unknown = await view.evaluate(
          `document.querySelector(${JSON.stringify(selector)}) !== null`,
        );

        expect(isShown).toBe(true);
      },
      { label: selector },
    );

  const enrol = async (code: string): Promise<void> => {
    // A late font can move the field from under the click, and the code is then typed nowhere.
    await waitFor(
      async () => {
        await view.click('input[autocomplete=one-time-code]');

        const isReady: unknown = await view.evaluate(
          "document.activeElement?.matches('input[autocomplete=one-time-code]') === true",
        );

        expect(isReady).toBe(true);
      },
      { label: 'the code field' },
    );

    await view.type(code);
    await view.press('Enter');
  };

  // Runs the script in the page open now and at the start of each page opened after it.
  const addScript = async (script: string): Promise<void> => {
    await view.cdp('Page.addScriptToEvaluateOnNewDocument', { source: script });
    await view.evaluate(script);
  };

  // Resolves once the page has drawn what it holds now.
  const waitForPaint = async (): Promise<void> => {
    await view.evaluate(
      'new Promise((resolve) => { requestAnimationFrame(() => { requestAnimationFrame(() => { resolve(null); }); }); })',
    );
  };

  const updateWindow = async (windowState: string, visibility: string): Promise<void> => {
    const target = await view.cdp<{ windowId: number }>('Browser.getWindowForTarget');

    await view.cdp('Browser.setWindowBounds', {
      windowId: target.windowId,
      bounds: { windowState },
    });

    await waitFor(
      async () => {
        const shown: unknown = await view.evaluate('document.visibilityState');

        expect(shown).toBe(visibility);
      },
      { label: visibility },
    );
  };

  const addAuthenticator = async (): Promise<void> => {
    await view.cdp('WebAuthn.enable');

    await view.cdp('WebAuthn.addVirtualAuthenticator', {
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
  };

  // Clicks as a person does, so a button that is hidden, transparent or covered fails the test. Each
  // try finds the button again until a click by hand reaches it, because a late read can move it or
  // keep it off. The window hears the click before the page's own handlers can stop it.
  const clickButton = async (label: string, timeoutMs?: number): Promise<void> => {
    const script = `(() => {
      // nothing behind a modal dialog takes a click
      const dialog = [...document.querySelectorAll('dialog:modal')].at(-1);
      const button = [...(dialog ?? document).querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent) === ${JSON.stringify(label)} && b.checkVisibility({ opacityProperty: true, visibilityProperty: true }));
      document.querySelector('[data-clicked-by-test]')?.removeAttribute('data-clicked-by-test');
      globalThis.removeEventListener('click', globalThis.hearClickByTest, { capture: true });
      globalThis.isClickHeardByTest = false;
      globalThis.hearClickByTest = (event) => {
        if (!event.isTrusted || !button?.contains(event.target)) return;
        globalThis.isClickHeardByTest = true;
        globalThis.removeEventListener('click', globalThis.hearClickByTest, { capture: true });
      };
      globalThis.addEventListener('click', globalThis.hearClickByTest, { capture: true });
      button?.setAttribute('data-clicked-by-test', '');
      button?.scrollIntoView({ block: 'nearest' });
      return button !== undefined;
    })()`;

    const attemptMs = timeoutMs === undefined ? clickTryMs : Math.min(clickTryMs, timeoutMs / 2);

    try {
      await waitFor(
        async () => {
          const isFound: unknown = await view.evaluate(script);

          expect(isFound).toBe(true);

          await view.click('[data-clicked-by-test]', { timeout: attemptMs });

          // A read that fails met a page that was leaving, so the click left it.
          const heard = await toSettledResult(
            view.evaluate('globalThis.isClickHeardByTest !== false'),
          );

          expect(heard.status === 'rejected' || heard.value === true).toBe(true);
        },
        { label, ...(timeoutMs === undefined ? {} : { timeoutMs }) },
      );
    } finally {
      // A page that has gone holds nothing to clear, so a failed clear changes nothing.
      await toSettledResult(
        view.evaluate(
          "(() => { globalThis.removeEventListener('click', globalThis.hearClickByTest, { capture: true }); delete globalThis.hearClickByTest; delete globalThis.isClickHeardByTest; })()",
        ),
      );
    }
  };

  const continueToPage = async (): Promise<void> => {
    const hasPermissions: unknown = await view.evaluate(
      'document.querySelector(\'main[aria-label="Device permissions"]\') !== null',
    );

    if (hasPermissions === true) {
      await clickButton('Continue');
    }
  };

  return {
    view,
    waitForText,
    waitForPaint,
    waitForSelector,
    enrol,

    // Gives the browser a passkey holder that says yes to every sheet, as a person with a finger on it.
    addAuthenticator,

    // Enrols the browser and adds its first passkey, on a passkey holder of its own.
    signInWithPasskey: async () => {
      const code = await readCode();

      await view.navigate(`${url}/`);

      await addAuthenticator();
      await waitForSelector('input[autocomplete=one-time-code]');
      await enrol(code);
      await clickButton('Add a passkey');
      await waitForSelector('body:not(:has(dialog[open][aria-label="Add a passkey"]))');
      await continueToPage();
    },

    // Lets the page's own clock read later than it is, as after a sleep, and starts no timer early.
    advancePageClock: async (durationMs: number) => {
      await view.evaluate(`(() => {
        const readNow = Date.now.bind(Date);
        Date.now = () => readNow() + ${String(durationMs)};
      })()`);
    },

    // Presses a tick box by the words beside it.
    clickTickBox: async (label: string) => {
      await view.evaluate(`(() => {
        document.querySelector('[data-ticked-by-test]')?.removeAttribute('data-ticked-by-test');
        [...document.querySelectorAll('label')]
          .find((row) => row.textContent === ${JSON.stringify(label)})
          ?.setAttribute('data-ticked-by-test', '');
      })()`);

      await view.click('[data-ticked-by-test]');
    },

    // Counts the passkey sheets that this page opens from now on, for readSheetCount.
    countSheets: async () => {
      await view.evaluate(`(() => {
        const open = navigator.credentials.get.bind(navigator.credentials);
        globalThis.sheetCount = 0;
        navigator.credentials.get = (options) => {
          globalThis.sheetCount += 1;
          return open(options);
        };
      })()`);
    },
    readSheetCount: (): Promise<unknown> => view.evaluate('globalThis.sheetCount'),

    // Replaces what a field holds, as a person who selects it all and types over it.
    writeField: async (selector: string, text: string) => {
      await view.evaluate(`(() => {
        const field = document.querySelector(${JSON.stringify(selector)});
        field.focus();
        field.select();
        document.execCommand('insertText', false, ${JSON.stringify(text)});
      })()`);
    },

    // Chooses the first option of a group in a list, as a person who opens the list does.
    updateChoice: async (selector: string, group: string) => {
      await view.evaluate(`(() => {
        const list = document.querySelector(${JSON.stringify(selector)});
        const option = [...list.querySelectorAll('optgroup')].find((g) => g.label === ${JSON.stringify(group)}).querySelector('option');
        option.selected = true;
        list.dispatchEvent(new Event('change', { bubbles: true }));
      })()`);
    },

    // Chooses the option with the value in a list.
    updateOption: async (selector: string, value: string) => {
      await view.evaluate(`(() => {
        const list = document.querySelector(${JSON.stringify(selector)});
        [...list.options].find((option) => option.value === ${JSON.stringify(value)}).selected = true;
        list.dispatchEvent(new Event('change', { bubbles: true }));
      })()`);
    },

    // Opens every card of the approvals page, each of which is one line at first.
    openCards: async () => {
      await waitForSelector('main section button[aria-expanded=false]');

      await view.evaluate(
        "document.querySelectorAll('main section button[aria-expanded=false]').forEach((line) => line.click())",
      );
    },

    // Opens the conversation, enrolling the browser first when it has no session. It adds no passkey.
    signIn: async () => {
      await view.navigate(`${url}/`);

      await waitForSelector(
        'textarea, input[autocomplete=one-time-code], main[aria-label="Device permissions"]',
      );

      const isEnrolling: unknown = await view.evaluate(
        "document.querySelector('input[autocomplete=one-time-code]') !== null",
      );

      if (isEnrolling === true) {
        const code = await readCode();

        await enrol(code);
        await clickButton('Not now');
      }

      await continueToPage();
      await waitForSelector('textarea');
    },
    send: async (text: string) => {
      const field = 'textarea[aria-label="Message"]';

      await waitForSelector(`${field}:enabled`);

      await view.click(field);
      await view.type(text);

      await waitForSelector(`form:has(${field}) button[type=submit]:enabled`);

      await view.press('Enter');
    },

    clickButton,

    // Edits the focused field with the browser's own command, as its keys do: selectAll, cut, paste or undo.
    pressEditKeys: async (command: 'selectAll' | 'cut' | 'paste' | 'undo' | 'redo') => {
      await view.cdp('Input.dispatchKeyEvent', { type: 'keyDown', commands: [command] });
      await view.cdp('Input.dispatchKeyEvent', { type: 'keyUp' });
    },

    // Picks a file in a file field, as a person does in the browser's own window.
    updateFileField: async (selector: string, path: string) => {
      const page = await view.cdp<{ root: { nodeId: number } }>('DOM.getDocument');

      const field = await view.cdp<{ nodeId: number }>('DOM.querySelector', {
        nodeId: page.root.nodeId,
        selector,
      });

      await view.cdp('DOM.setFileInputFiles', { nodeId: field.nodeId, files: [path] });
    },

    // Holds each reply that names the operation in its request, until releaseReplies lets them go.
    holdReplies: async (operation: string) => {
      await addScript(`(() => {
        const send = globalThis.fetch;
        const gate = Promise.withResolvers();
        globalThis.releaseHeldReplies = gate.resolve;
        globalThis.hasHeldReply = false;
        globalThis.fetch = async (input, init) => {
          const request = new Request(input, init);
          const body = request.method === 'GET' ? '' : await request.clone().text();
          const reply = await send(request);
          if (body.includes(${JSON.stringify(operation)})) {
            globalThis.hasHeldReply = true;
            await gate.promise;
          }
          return reply;
        };
      })()`);
    },

    waitForHeldReply: () =>
      waitFor(async () => {
        const held = await view.evaluate('globalThis.hasHeldReply');

        expect(held).toBeTrue();
      }),

    // Answers each request that names the operation with this value, and never sends it to nixie.
    replaceReplies: async (operation: string, value: unknown) => {
      const reply = JSON.stringify({ json: { kind: 'done', actionID: 'action-page', value } });

      await addScript(`(() => {
        const send = globalThis.fetch;
        globalThis.fetch = async (input, init) => {
          const request = new Request(input, init);
          const body = request.method === 'GET' ? '' : await request.clone().text();
          return body.includes(${JSON.stringify(operation)})
            ? new Response(${JSON.stringify(reply)}, { headers: { 'content-type': 'application/json' } })
            : send(request);
        };
      })()`);
    },

    // Loses each request that names the operation, as a dropped connection does.
    failRequests: async (operation: string) => {
      await addScript(`(() => {
        const send = globalThis.fetch;
        globalThis.fetch = async (input, init) => {
          const request = new Request(input, init);
          const body = request.method === 'GET' ? '' : await request.clone().text();
          if (body.includes(${JSON.stringify(operation)})) throw new TypeError('Failed to fetch');
          return send(request);
        };
      })()`);
    },

    // Loses the reply to each request that names the operation, once nixie has answered it, until
    // the page loads again.
    loseReplies: async (operation: string) => {
      await view.evaluate(`(() => {
        const send = globalThis.fetch;
        globalThis.fetch = async (input, init) => {
          const request = new Request(input, init);
          const body = request.method === 'GET' ? '' : await request.clone().text();
          const reply = await send(request);
          if (body.includes(${JSON.stringify(operation)})) throw new TypeError('Failed to fetch');
          return reply;
        };
      })()`);
    },
    releaseReplies: async () => {
      await view.evaluate('globalThis.releaseHeldReplies()');
    },

    // Notes on each frame whether a button with this label can be pressed, for readPressable.
    watchPressable: async (label: string) => {
      await addScript(`(() => {
        globalThis.wasPressable = false;
        const look = () => {
          globalThis.wasPressable ||= [...document.querySelectorAll('button')].some((b) => (b.getAttribute('aria-label') ?? b.textContent) === ${JSON.stringify(label)} && !b.matches(':disabled, [aria-disabled=true]'));
          requestAnimationFrame(look);
        };
        requestAnimationFrame(look);
      })()`);
    },

    // Chrome waits for a summary out of view, or one that the page has drawn anew, until the test
    // times out, so each try finds the summary again and scrolls to it, until its fold is open.
    openSummary: async (label: string) => {
      const marker = `[data-opened-by-test=${JSON.stringify(label)}]`;

      const readFold = (): Promise<unknown> =>
        view.evaluate(`(() => {
          document.querySelector(${JSON.stringify(marker)})?.removeAttribute('data-opened-by-test');
          const summary = [...document.querySelectorAll('summary')].find((each) => (each.getAttribute('aria-label') ?? each.textContent) === ${JSON.stringify(label)});
          summary?.setAttribute('data-opened-by-test', ${JSON.stringify(label)});
          summary?.scrollIntoView({ block: 'nearest' });
          if (summary === undefined) return 'missing';
          return summary.parentElement?.open === true ? 'open' : 'folded';
        })()`);

      await waitFor(
        async () => {
          if ((await readFold()) === 'folded') {
            await view.click(marker, { timeout: clickTryMs });
          }

          const fold = await readFold();

          expect(fold).toBe('open');
        },
        { label },
      );
    },

    // Resolves once a button with this label can be pressed.
    waitForButton: async (label: string) => {
      await waitFor(
        async () => {
          const isOn: unknown = await view.evaluate(
            `[...document.querySelectorAll('button')].some((b) => (b.getAttribute('aria-label') ?? b.textContent) === ${JSON.stringify(label)} && !b.matches(':disabled, [aria-disabled=true]'))`,
          );

          expect(isOn).toBe(true);
        },
        { label },
      );
    },

    // Whether the watched button could be pressed in any frame since the watch began.
    readPressable: async (): Promise<unknown> => {
      await waitForPaint();

      return view.evaluate('globalThis.wasPressable');
    },

    // Notes on each frame where the button with this label sits, for readButtonTops.
    watchButton: async (label: string) => {
      await addScript(`(() => {
        globalThis.watchedButtonTops = [];
        const look = () => {
          const button = [...document.querySelectorAll('button')].find((b) =>
            (b.getAttribute('aria-label') ?? b.textContent) === ${JSON.stringify(label)}
          );
          const top = button?.getBoundingClientRect().top;
          if (top !== undefined && top !== globalThis.watchedButtonTops.at(-1)) globalThis.watchedButtonTops.push(top);
          requestAnimationFrame(look);
        };
        look();
      })()`);
    },

    // Each place the watched button has had on this page, in order; one place when it never moved.
    readButtonTops: async (): Promise<unknown> => {
      await waitForPaint();

      return view.evaluate('globalThis.watchedButtonTops');
    },
    setOffline: async (isOffline: boolean) => {
      await view.cdp('Network.emulateNetworkConditions', {
        offline: isOffline,
        latency: 0,
        downloadThroughput: -1,
        uploadThroughput: -1,
      });
    },

    // Takes the page off screen, as another tab or a minimized window does.
    hide: () => updateWindow('minimized', 'hidden'),
    show: () => updateWindow('normal', 'visible'),
    blockLiveUpdates: async () => {
      await view.cdp('Network.setBlockedURLs', { urls: ['*/rpc/live/follow*'] });
    },
  };
}
