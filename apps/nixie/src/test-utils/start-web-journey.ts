import { expect } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildNixieClient, clientHeaderName } from '@heynixie/contract';
import type { NixieClient } from '@heynixie/contract';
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
  // What the model answers in the conversation, in order.
  readonly conversation: readonly JourneyTurn[];

  // What it answers in the task of this name, whose requests mix with the conversation's.
  readonly task?: { readonly name: string; readonly turns: readonly JourneyTurn[] };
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
  const model = createJourneyResponder(buildTurns(plan));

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

  // Marks what the script gives, once it is on the page, so that MARKED selects it, and focuses it.
  const markElement = async (script: string, label: string): Promise<void> => {
    await waitFor(
      async () => {
        const isMarked: unknown = await page.view.evaluate(`(() => {
          const found = ${script};
          document.querySelector('${MARKED}')?.removeAttribute('data-marked-by-test');
          found?.setAttribute('data-marked-by-test', '');
          found?.focus();
          return found instanceof HTMLElement && document.activeElement === found;
        })()`);

        expect(isMarked).toBe(true);
      },
      { label },
    );
  };

  // Follows a link from the keyboard. A list that loads above a link moves it, and a click that lands
  // just then misses.
  const openLink = async (place: string, label: string): Promise<void> => {
    await markElement(
      `[...document.querySelectorAll('${place} a')].find((link) => link.textContent.trim() === ${JSON.stringify(label)} && link.checkVisibility())`,
      label,
    );

    await page.view.press('Enter');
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

    // Opens a page from the menu that every page has.
    openPage: async (label: string): Promise<void> => {
      await page.clickButton('Menu');

      await openLink('dialog[aria-label=Menu][open]', label);

      // The menu hands focus back to its button in its close event, a task after the link closes it. A
      // link that the next step focuses before then loses focus, and its Enter opens the menu again.
      await page.waitForSelector('button[aria-label="Menu"][aria-expanded="false"]');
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

// Each request gets the next answer of its own thread, whichever thread asks first. A request past the
// last answer of its thread gets an error, as one of a model out of service does.
function buildTurns(plan: WebJourneyPlan): readonly JourneyTurn[] {
  const task = plan.task;
  const conversation = [...plan.conversation];
  const taskTurns = [...(task?.turns ?? [])];

  // how the prompt of the task begins, as the JSON of a request writes it
  const marker =
    task === undefined ? null : JSON.stringify(`You are "${task.name}", a task`).slice(1, -1);

  return Array.from({ length: conversation.length + taskTurns.length }, () => (body) => {
    const isTask = marker !== null && body.includes(marker);
    const turn = (isTask ? taskTurns : conversation).shift();

    return turn === undefined
      ? Promise.reject(new Error('the script holds no more answers for this thread'))
      : turn(body);
  });
}
