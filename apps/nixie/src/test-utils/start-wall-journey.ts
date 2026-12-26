import { onTestFinished } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ActAnswerOf, InputOf, OperationName, OutputOf } from '@heynixie/contract';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { openBrowserPage } from './open-browser-page.ts';
import { readInstalledStore } from './read-installed-store.ts';
import { startServedJourney } from './start-served-journey.ts';
import { writeStoreCopy } from './write-store-copy.ts';

const installed = await readInstalledStore(Date.UTC(2026, 11, 16, 12));

export interface WallJourneyPlan {
  // Writes the web client's build into the folder, and returns where.
  readonly writeWebDir: (folder: string) => Promise<string>;
}

const post = z.looseObject({
  type: z.string().optional(),
  name: z.string().optional(),
  data: z.json().optional(),
  message: z.string().optional(),
});

type Post = z.output<typeof post>;

// Runs nixie with a Chrome tab signed in as a wall screen that is on, for tests of a widget's page in
// the browser under the policies that nixie sends. It stops all of it when the test finishes.
export async function startWallJourney(plan: WallJourneyPlan) {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-wall-'));

  // the store closes before its folder goes
  const opened: { stop: (() => Promise<unknown>) | null } = { stop: null };

  onTestFinished(async () => {
    await opened.stop?.();

    await rm(folder, { recursive: true, force: true });
  });

  const store = await writeStoreCopy(folder, installed);
  const webDir = await plan.writeWebDir(folder);
  const served = await startServedJourney(store, 0, { webDir });

  opened.stop = served.stop;

  const desk = await served.enrol('desk');

  const you = served.client(desk.token);

  const act = async <Name extends OperationName>(
    name: Name,
    input: InputOf<Name>,
  ): Promise<OutputOf<Name>> => {
    const result = await you.act(name, input);

    return requireDone(result);
  };

  const issueScreenCode = async (): Promise<string> => {
    const issued = await act('devices.issue-code', {
      clientActionID: crypto.randomUUID(),
      sessionKind: 'screen',
    });

    invariant(issued.kind === 'issued', 'nixie issued no code');

    return issued.code;
  };

  const page = await openBrowserPage(served.url, issueScreenCode);

  // Notes what each frame sends to the page around it.
  await page.view.cdp('Page.addScriptToEvaluateOnNewDocument', {
    source: `globalThis.posts = [];
      addEventListener('message', (event) => { if (event.source !== window) posts.push(event.data); });`,
  });

  await page.view.navigate(`${served.url}/screen`);
  await page.waitForSelector('input[autocomplete=one-time-code]');

  const code = await issueScreenCode();

  await page.enrol(code);
  await page.clickButton('Switch on screen');
  await page.waitForSelector('main[aria-label=Screen]');

  const readPosts = async (): Promise<readonly Post[]> => {
    const read: unknown = await page.view.evaluate('JSON.stringify(globalThis.posts)');

    return z.array(post).parse(JSON.parse(String(read)));
  };

  const readWall = async () => {
    const screens = await act('screens.list', {});

    const wall = screens.find((screen) => screen.kind === 'screen');

    invariant(wall !== undefined, 'the wall screen is on the list');

    return wall;
  };

  return {
    ...page,
    url: served.url,
    act,
    readWall,
    readPosts,

    // Resolves to the data of the first event with this name that a widget's page sends.
    waitForSent: (name: string) =>
      waitFor(
        async () => {
          const posts = await readPosts();

          const sent = posts.find((one) => one.type === 'event' && one.name === name);

          invariant(sent !== undefined, `no page sent ${name}: ${JSON.stringify(posts)}`);

          return sent.data;
        },
        { label: name },
      ),

    // Fills the wall screen with a widget of this page, and returns its instance's ID.
    fill: async (html: string, files: Readonly<Record<string, string>> = {}): Promise<string> => {
      const written = await act('screens.write-widget', {
        name: 'Pond',
        manifest: {},
        put: Object.entries({ ...files, 'index.html': html }).map(([path, text]) => ({
          path,
          text,
        })),
      });

      const widgetID = written.widgetID;

      await act('screens.publish-widget', { widgetID, revision: written.revision });

      const added = await act('screens.add-instance', { widgetID, name: 'Pond', inputs: {} });
      const wall = await readWall();

      await act('screens.set-layout', {
        screenID: wall.screenID,
        columns: ['1fr'],
        rows: ['1fr'],
        regions: [{ region: 'pond', column: 1, row: 1 }],
      });

      await act('screens.place', {
        screenID: wall.screenID,
        region: 'pond',
        instanceID: added.instanceID,
      });

      await page.waitForSelector('iframe');

      return added.instanceID;
    },
  };
}

function requireDone<Name extends OperationName>(result: ActAnswerOf<Name>): OutputOf<Name> {
  if (result.kind !== 'done') {
    throw new Error(`nixie answered ${JSON.stringify(result)}`);
  }

  return result.value;
}
