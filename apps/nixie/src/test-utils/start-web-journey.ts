import { expect } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildNixieClient, clientHeaderName } from '@heynixie/contract';
import type { NixieClient } from '@heynixie/contract';
import { toSettledResult } from '@zgeoff/std';
import { registerTestCleanup, waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { buildJourneyClock } from './build-journey-clock.ts';
import { createJourneyResponder } from './create-journey-responder.ts';
import { openBrowserPage } from './open-browser-page.ts';
import { startNotifiedJourney } from './start-notified-journey.ts';
import type { NotifiedJourneyPlan } from './start-notified-journey.ts';
import type { JourneyTurn } from './write-journey-model.ts';
import { writeJourneyStore } from './write-journey-store.ts';
import { writeWebClientBuild } from './write-web-client-build.ts';

export interface WebJourneyPlan extends Pick<NotifiedJourneyPlan, 'standIns'> {
  readonly conversation: readonly JourneyTurn[];
}

const STARTED_AT_MS = Date.UTC(2026, 11, 16, 12);

// what a step marked last, to type in it
const MARKED = '[data-marked-by-test]';

// Runs nixie with a Chrome tab signed in by a passkey, for a test that goes through several pages as a
// person does. The model answers in this process, because a request from a sandbox takes a second. It
// stops nixie and closes the tab when the test finishes.
export async function startWebJourney(plan: WebJourneyPlan) {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-web-'));

  registerTestCleanup(() => rm(folder, { recursive: true, force: true }));

  const clock = buildJourneyClock(STARTED_AT_MS);
  const model = createJourneyResponder(plan.conversation);

  const served = await startNotifiedJourney({
    clock,
    store: await writeJourneyStore(folder),
    webDir: await writeWebClientBuild(folder),
    model: model.buildDirect(),
    standIns: plan.standIns ?? {},
  });

  registerTestCleanup(served.stop);

  const page = await openBrowserPage(served.url, served.issueCode);

  await page.signInWithPasskey();

  // Marks what the script gives, once it is on the page, and focuses it.
  const markElement = async (script: string, label: string): Promise<void> => {
    await waitFor(
      async () => {
        const isMarked: unknown = await page.view.evaluate(buildMarkScript(script));

        expect(isMarked).toBe(true);
      },
      { label },
    );
  };

  // Follows a link from the keyboard. A list that loads above a link moves it, and a click that lands
  // just then misses. A page that draws the link again, or moves the focus, between the mark and the
  // press loses the press, so each try marks the link again until the link itself hears the press.
  const openLink = async (place: string, label: string): Promise<void> => {
    const listen = `
      globalThis.removeEventListener('click', globalThis.hearLinkByTest, { capture: true });
      globalThis.isLinkHeardByTest = false;
      globalThis.hearLinkByTest = (event) => {
        if (!event.isTrusted || event.target !== found || !found.isConnected) return;
        globalThis.isLinkHeardByTest = true;
        globalThis.removeEventListener('click', globalThis.hearLinkByTest, { capture: true });
      };
      globalThis.addEventListener('click', globalThis.hearLinkByTest, { capture: true });
    `;

    const script = buildMarkScript(
      `[...document.querySelectorAll('${place} a')].find((link) => link.textContent.trim() === ${JSON.stringify(label)} && link.checkVisibility())`,
      listen,
    );

    try {
      await waitFor(
        async () => {
          const isMarked: unknown = await page.view.evaluate(script);

          expect(isMarked).toBe(true);

          await page.view.press('Enter');

          // Only the document that heard the press holds true: a page that left or loaded again
          // before the read lost the press.
          const heard = await toSettledResult(page.view.evaluate('globalThis.isLinkHeardByTest'));

          expect(heard.status === 'fulfilled' && heard.value === true).toBe(true);
        },
        { label },
      );
    } finally {
      // A page that has gone holds nothing to clear, so a failed clear changes nothing.
      await toSettledResult(
        page.view.evaluate(
          "(() => { globalThis.removeEventListener('click', globalThis.hearLinkByTest, { capture: true }); delete globalThis.hearLinkByTest; delete globalThis.isLinkHeardByTest; })()",
        ),
      );
    }
  };

  const markField = (label: string): Promise<void> =>
    markElement(
      `[...document.querySelectorAll('label')].find((shown) => shown.textContent.trim().startsWith(${JSON.stringify(label)}))?.control`,
      label,
    );

  const client = (token: string | null): NixieClient =>
    buildNixieClient({
      baseURL: served.url,
      fetch: (input, init) => fetch(input, init),
      headers: {
        [clientHeaderName]: 'journey',
        ...(token === null ? {} : { authorization: `Bearer ${token}` }),
      },
    });

  return {
    ...page,
    clock,

    // Follows the first link with this label on the open page, leaving out the menu's.
    openPageLink: (label: string): Promise<void> => openLink('main', label),

    openPage: async (
      label:
        | 'Threads'
        | 'Rules'
        | 'Approvals'
        | 'Activity'
        | 'Triggers'
        | 'Agents'
        | 'Memory'
        | 'Call settings'
        | 'Notebook',
    ): Promise<void> => {
      const area = {
        Threads: 'Yap',
        Triggers: 'Yap',
        Rules: 'Tinker',
        'Call settings': 'Tinker',
        Approvals: 'Gossip',
        Activity: 'Gossip',
        Agents: 'Friends',
        Memory: 'Brain',
        Notebook: 'Stuff',
      }[label];

      await openLink('nav[aria-label="Main"]', area);

      const place = area === 'Tinker' ? 'main' : `aside nav[aria-label="${area}"]`;
      const link = label === 'Threads' ? 'All threads' : label;

      await openLink(place, link);
    },

    // Types over what the field whose label starts so holds.
    writeLabelled: async (label: string, text: string): Promise<void> => {
      await markField(label);

      await page.writeField(MARKED, text);
    },

    // Chooses the option with the value in the list whose label starts so.
    updateLabelled: async (label: string, value: string): Promise<void> => {
      await markField(label);

      await page.updateOption(MARKED, value);
    },

    // Gives the browser a microphone that you allow, which hears a steady tone.
    addMicrophone: async (): Promise<void> => {
      await page.view.evaluate(`(() => {
        navigator.mediaDevices.getUserMedia = async () => {
          const context = new AudioContext();
          const tone = context.createOscillator();
          const heard = context.createMediaStreamDestination();
          tone.connect(heard);
          tone.start();
          return heard.stream;
        };
      })()`);
    },

    // The API as another device of yours reaches it.
    openDevice: async (): Promise<NixieClient> => {
      const enrolled = await client(null).session.enrol({
        clientActionID: 'enrol-laptop',
        code: await served.issueCode(),
        deviceName: 'Laptop',
        tokenDelivery: 'bearer',
      });

      invariant(enrolled.token !== undefined, 'the enrolment sent no bearer token');

      return client(enrolled.token);
    },

    openThreadInAnotherTab: async (threadID: string) => {
      const tab = await openBrowserPage(served.url, served.issueCode);

      await tab.signIn();
      await tab.view.navigate(`${served.url}/threads/${encodeURIComponent(threadID)}`);

      return tab;
    },
  };
}

// Builds a page script that marks what the script gives, so that MARKED selects it, focuses it, and
// then runs what follows with it as `found`. The page script returns whether the mark held.
function buildMarkScript(script: string, then = ''): string {
  return `(() => {
    const found = ${script};
    document.querySelector('${MARKED}')?.removeAttribute('data-marked-by-test');
    found?.setAttribute('data-marked-by-test', '');
    found?.focus();
    const isMarked = found instanceof HTMLElement && document.activeElement === found;
    if (isMarked) { ${then} }
    return isMarked;
  })()`;
}
