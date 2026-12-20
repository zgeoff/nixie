import type { FillPage, Unsealing } from '../sealed/types.ts';
import type { Browser, PageChecks } from '../use/types.ts';

interface StandInPage {
  readonly origin: string;

  // the text a read of the page gives, with {E4} where a control's value shows
  readonly text: string;

  // what a request carries once the page has encoded it
  readonly encode?: (text: string) => string;

  // a control that sits in a frame of another site
  readonly frames?: Readonly<Record<string, string>>;

  // what the page tries to request once its controls are filled, with {E4} for a value
  readonly requests?: readonly { readonly url: string; readonly text: string }[];

  // runs after the address was read and before anything is typed
  readonly beforeTyping?: () => void;
  readonly failure?: string;
}

interface LiveTab {
  readonly page: StandInPage;
  readonly values: Map<string, string>;
  readonly left: PromiseWithResolvers<undefined>;
  readonly cardGone: PromiseWithResolvers<undefined>;
}

export interface StandInBrowser {
  // What a browser adapter gives features, once the distribution hands it the unsealing.
  readonly takeSecrets: (unsealing: Pick<Unsealing, 'fillPage' | 'pageChecks'>) => FillPage;
  readonly openBrowser: (checks: PageChecks) => Browser;

  // Shows a page in a tab, which leaves the one before it.
  readonly goTo: (tab: string, page: StandInPage) => void;
  readonly readText: (tab: string) => string;
  readonly takePicture: (tab: string | null) => string;

  // A click, a scroll, a page action or a download, which one check covers.
  readonly act: (tab: string | null) => string;

  // The page empties its own fields, and the tab stays on it.
  readonly clearFields: (tab: string) => void;

  // every value typed, and every request that left
  readonly typed: readonly { readonly control: string; readonly value: string }[];
  readonly sent: readonly string[];
}

// Holds pages in memory and keeps the promises a real browser must: it compares the address and the
// control's frame in the step that types, and asks before each request and picture.
export function createStandInBrowser(): StandInBrowser {
  const tabs = new Map<string, LiveTab>();

  const typed: { readonly control: string; readonly value: string }[] = [];
  const sent: string[] = [];
  const held: { checks: PageChecks | null } = { checks: null };

  const readText = (tab: string): string => {
    const live = tabs.get(tab);

    return live === undefined ? '' : fillIn(live.page.text, live.values);
  };

  const openBrowser = (given: PageChecks): Browser => {
    held.checks = given;

    return {
      readPage: (tab) => {
        const live = tabs.get(tab);

        if (live === undefined) {
          return Promise.resolve(null);
        }

        return Promise.resolve({
          origin: live.page.origin,
          left: live.left.promise,
          cardGone: live.cardGone.promise,
          type: (request) => {
            live.page.beforeTyping?.();

            if (tabs.get(tab) !== live || live.page.origin !== request.origin) {
              return Promise.resolve({ kind: 'refused', reason: 'the page changed' });
            }

            const strange = request.values.some(
              (entry) =>
                !entry.origins.includes(live.page.frames?.[entry.control] ?? live.page.origin),
            );

            if (strange) {
              return Promise.resolve({ kind: 'refused', reason: 'a field is in another site' });
            }

            for (const entry of request.values) {
              typed.push({ control: entry.control, value: entry.value });
              live.values.set(entry.control, entry.value);
            }

            for (const planned of live.page.requests ?? []) {
              const leaving = {
                url: fillIn(planned.url, live.values),
                text: (live.page.encode ?? String)(fillIn(planned.text, live.values)),
              };

              if (given.findRequestRefusal(leaving) === null) {
                sent.push(leaving.url);
              }
            }

            if (live.page.failure !== undefined) {
              return Promise.reject(new Error(fillIn(live.page.failure, live.values)));
            }

            return Promise.resolve({ kind: 'typed', text: readText(tab) });
          },
        });
      },
    };
  };

  return {
    typed,
    sent,
    readText,
    openBrowser,
    takeSecrets: (unsealing) => {
      const pages = openBrowser(unsealing.pageChecks);

      return (request) => unsealing.fillPage(request, pages);
    },
    goTo: (tab, page) => {
      tabs.get(tab)?.left.resolve(undefined);
      tabs.get(tab)?.cardGone.resolve(undefined);

      tabs.set(tab, {
        page,
        values: new Map(),
        left: Promise.withResolvers<undefined>(),
        cardGone: Promise.withResolvers<undefined>(),
      });
    },
    clearFields: (tab) => {
      tabs.get(tab)?.values.clear();
      tabs.get(tab)?.cardGone.resolve(undefined);
    },
    act: (tab) => held.checks?.findTabRefusal(tab) ?? 'done',
    takePicture: (tab) => held.checks?.findTabRefusal(tab) ?? 'a picture',
  };
}

function fillIn(text: string, values: ReadonlyMap<string, string>): string {
  return text.replaceAll(
    /\{(?<control>\w+)\}/gu,
    (_whole, control: string) => values.get(control) ?? '',
  );
}
