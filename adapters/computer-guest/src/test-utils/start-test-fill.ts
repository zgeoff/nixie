import type { GuestPage } from '@heynixie/computer-wire';
import { systemClock } from '@zgeoff/std';
import type { TabReply } from '../browser/build-stop.ts';
import type { FillNews, FoundFill } from '../daemon/types.ts';
import type { FillAsk } from '../fill/type-secrets.ts';
import { typeSecrets } from '../fill/type-secrets.ts';
import { findTestControl } from './find-test-control.ts';
import type { TestBrowser, TestBrowserOptions } from './start-test-browser.ts';
import { startTestBrowser } from './start-test-browser.ts';

interface TestFill {
  // the plain values by the names of their controls
  readonly plain?: Readonly<Record<string, string>>;

  // the secret values by the names of their controls, or null when nixie opens none
  readonly secrets: Readonly<Record<string, string>>;
  readonly cardFields?: Readonly<
    Record<string, NonNullable<FillAsk['cardFields']>[number]['part']>
  >;
  readonly submit: string;

  // whether the page's total must stay
  readonly keepsTotal?: boolean;
  readonly expect?: readonly { readonly control: string; readonly text: string }[];
  readonly isRefused?: boolean;

  // runs while nixie opens the values
  readonly onOpening?: () => Promise<unknown>;

  // aborts once nobody waits for the fill
  readonly signal?: AbortSignal;
}

export interface TestFillBrowser extends TestBrowser {
  readonly fill: (page: GuestPage, fill: TestFill) => Promise<TabReply>;

  // what the guest found, for each time it asked nixie to open values
  readonly found: FoundFill[];
  readonly news: FillNews[];

  // runs a script in the page of the first tab
  readonly runScript: (script: string) => Promise<unknown>;
}

// A browser whose fills are answered by a nixie that opens the values the test gives.
export async function startTestFill(options: TestBrowserOptions): Promise<TestFillBrowser> {
  const browser = await startTestBrowser(options);

  const found: FoundFill[] = [];
  const news: FillNews[] = [];

  return {
    ...browser,
    found,
    news,
    runScript: (script) =>
      browser.state.tabs.get('t1')?.page.evaluate(script) ?? Promise.resolve(undefined),
    fill: (page, fill) => {
      const tab = browser.state.tabs.get(page.tab);

      if (tab === undefined) {
        throw new Error('the page has no tab');
      }

      const nameControl = (name: string): string => findTestControl(page, name).control;

      const total =
        fill.keepsTotal === true && page.total !== null
          ? [{ control: page.total.control, text: page.total.text }]
          : [];

      return typeSecrets(
        tab,
        {
          kind: 'type-secrets',
          tab: page.tab,
          page: page.page,
          values: Object.entries(fill.plain ?? {}).map(([name, value]) => ({
            control: nameControl(name),
            value,
          })),
          fields: Object.keys(fill.secrets).map((name) => nameControl(name)),
          ...(fill.cardFields === undefined
            ? {}
            : {
                cardFields: Object.entries(fill.cardFields).map(([name, part]) => ({
                  control: nameControl(name),
                  part,
                })),
              }),
          expect: [...total, ...(fill.expect ?? [])],
          submit: nameControl(fill.submit),
        },
        {
          signal: fill.signal ?? new AbortController().signal,
          clock: systemClock,
          sendNews: (one) => {
            news.push(one);
          },
          openFill: async (one) => {
            found.push(one);

            await fill.onOpening?.();

            return fill.isRefused === true
              ? null
              : Object.entries(fill.secrets).map(([name, value]) => ({
                  control: nameControl(name),
                  value,
                }));
          },
        },
      );
    },
  };
}
