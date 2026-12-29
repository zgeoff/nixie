import type { FillRequest, Unsealing } from '../sealed/types.ts';
import type { FillPage, FillReport, FoundControl, OpenedFill, PageChecks } from '../use/types.ts';

interface StandInPage {
  readonly origin: string;

  // the text a read of the page gives, with {E4} where a control's value shows
  readonly text: string;

  // what a request carries once the page has encoded it
  readonly encode?: (text: string) => string;

  // a control that sits in a frame, 1 deep when no depth is given
  readonly frames?: Readonly<Record<string, { readonly origin: string; readonly depth?: number }>>;

  // controls that the page doesn't have
  readonly missing?: readonly string[];

  // the text that a control shows, for what a fill expects to read
  readonly shows?: Readonly<Record<string, string>>;
  readonly submitPostsTo?: string;

  // what the page tries to request once its controls are filled, with {E4} for a value
  readonly requests?: readonly { readonly url: string; readonly text: string }[];

  // runs after the controls were found and before anything is typed
  readonly beforeTyping?: () => void;

  // runs once the controls are filled and before the submit
  readonly beforeSubmit?: () => void;
  readonly failure?: string;
}

interface LiveTab {
  page: StandInPage;
  readonly values: Map<string, string>;
  readonly left: PromiseWithResolvers<undefined>;
  readonly secretGone: PromiseWithResolvers<undefined>;
}

// What a browser adapter gives features.
export type StandInFill = (request: FillRequest) => Promise<FillReport>;

export interface StandInBrowser {
  // What features get, once the distribution hands the browser the unsealing.
  readonly takeSecrets: (unsealing: Pick<Unsealing, 'fillPage' | 'pageChecks'>) => StandInFill;
  readonly openBrowser: (checks: PageChecks) => FillPage;

  // Shows a page in a tab, which leaves the one before it.
  readonly goTo: (tab: string, page: StandInPage) => void;

  // Changes the page that the tab shows, which stays the same document.
  readonly changePage: (tab: string, change: Partial<StandInPage>) => void;
  readonly readText: (tab: string) => string;
  readonly takePicture: (tab: string | null) => string;

  // A click, a scroll, a page action or a download, which one check covers.
  readonly act: (tab: string | null) => string;

  // The page empties its own fields, and the tab stays on it.
  readonly clearFields: (tab: string) => void;

  // every value typed, every submit pressed, and every request that left
  readonly typed: readonly { readonly control: string; readonly value: string }[];
  readonly pressed: readonly string[];
  readonly sent: readonly string[];
}

type FillStop = Extract<FillReport, { kind: 'stopped' }>['at'];

// Holds pages in memory and keeps the promises a real browser must: it reads the expected texts
// before it asks for a secret, checks again that the page and its frames are the ones it found, and
// asks before each request and picture.
export function createStandInBrowser(): StandInBrowser {
  const tabs = new Map<string, LiveTab>();

  const typed: { readonly control: string; readonly value: string }[] = [];
  const pressed: string[] = [];
  const sent: string[] = [];
  const held: { checks: PageChecks | null } = { checks: null };

  const readText = (tab: string): string => {
    const live = tabs.get(tab);

    return live === undefined ? '' : fillIn(live.page.text, live.values);
  };

  const openBrowser = (given: PageChecks): FillPage => {
    held.checks = given;

    const sendRequests = (live: LiveTab): void => {
      for (const planned of live.page.requests ?? []) {
        const leaving = {
          url: fillIn(planned.url, live.values),
          text: (live.page.encode ?? String)(fillIn(planned.text, live.values)),
        };

        if (given.findRequestRefusal(leaving) === null) {
          sent.push(leaving.url);
        }
      }
    };

    return async (fill) => {
      const live = tabs.get(fill.tab);

      if (live === undefined) {
        return { kind: 'stopped', hasFilled: false, at: { kind: 'site' }, page: null };
      }

      const readStop = (hasFilled: boolean, at: FillStop): FillReport => ({
        kind: 'stopped',
        hasFilled,
        at,
        page: { text: readText(fill.tab) },
      });

      const unmet = findUnmet(live.page, fill);

      if (unmet !== null) {
        return readStop(false, unmet);
      }

      const found = listControls(live.page, fill.fields);

      const opening = await fill.open({
        origin: live.page.origin,
        ...(live.page.submitPostsTo === undefined
          ? {}
          : { submitPostsTo: live.page.submitPostsTo }),
        controls: found,
        left: live.left.promise,
        secretGone: live.secretGone.promise,
      });

      if (opening.kind === 'stopped') {
        return readStop(false, opening.at);
      }

      live.page.beforeTyping?.();

      if (!isSame(tabs.get(fill.tab), live, fill.fields, found)) {
        return readStop(false, { kind: 'changed' });
      }

      for (const entry of [...fill.values, ...opening.values]) {
        typed.push({ control: entry.control, value: entry.value });
        live.values.set(entry.control, entry.value);
      }

      if (live.page.failure !== undefined) {
        throw new Error(fillIn(live.page.failure, live.values));
      }

      live.page.beforeSubmit?.();

      if (!isSame(tabs.get(fill.tab), live, fill.fields, found)) {
        return readStop(true, { kind: 'changed' });
      }

      const late = findUnmet(live.page, fill);

      if (late !== null) {
        return readStop(true, late);
      }

      pressed.push(fill.submit);

      sendRequests(live);

      return { kind: 'filled', hasFilled: true, page: { text: readText(fill.tab) } };
    };
  };

  return {
    typed,
    pressed,
    sent,
    readText,
    openBrowser,
    takeSecrets: (unsealing) => {
      const fillPage = openBrowser(unsealing.pageChecks);

      return (request) => unsealing.fillPage(request, fillPage);
    },
    goTo: (tab, page) => {
      tabs.get(tab)?.left.resolve(undefined);
      tabs.get(tab)?.secretGone.resolve(undefined);

      tabs.set(tab, {
        page,
        values: new Map(),
        left: Promise.withResolvers<undefined>(),
        secretGone: Promise.withResolvers<undefined>(),
      });
    },
    changePage: (tab, change) => {
      const live = tabs.get(tab);

      if (live !== undefined) {
        live.page = { ...live.page, ...change };
      }
    },
    clearFields: (tab) => {
      tabs.get(tab)?.values.clear();
      tabs.get(tab)?.secretGone.resolve(undefined);
    },
    act: (tab) => held.checks?.findTabRefusal(tab) ?? 'done',
    takePicture: (tab) => held.checks?.findPictureRefusal(tab) ?? 'a picture',
  };
}

function fillIn(text: string, values: ReadonlyMap<string, string>): string {
  return text.replaceAll(
    /\{(?<control>\w+)\}/gu,
    (_whole, control: string) => values.get(control) ?? '',
  );
}

// The first control that is missing, or that shows another text than the fill expects.
function findUnmet(page: StandInPage, fill: OpenedFill): FillStop | null {
  const wanted = [...fill.values.map((entry) => entry.control), ...fill.fields];
  const absent = wanted.find((control) => page.missing?.includes(control) === true);

  if (absent !== undefined) {
    return { kind: 'control', control: absent };
  }

  const wrong = fill.expect.find((entry) => page.shows?.[entry.control] !== entry.text);

  if (wrong !== undefined) {
    return { kind: 'expect', control: wrong.control };
  }

  return page.missing?.includes(fill.submit) === true
    ? { kind: 'submit', control: fill.submit }
    : null;
}

function listControls(page: StandInPage, controls: readonly string[]): readonly FoundControl[] {
  return controls.map((control) => {
    const frame = page.frames?.[control];

    return frame === undefined
      ? { control, origin: page.origin, depth: 0 }
      : { control, origin: frame.origin, depth: frame.depth ?? 1 };
  });
}

function isSame(
  now: LiveTab | undefined,
  live: LiveTab,
  controls: readonly string[],
  found: readonly FoundControl[],
): boolean {
  return (
    now === live && JSON.stringify(listControls(live.page, controls)) === JSON.stringify(found)
  );
}
