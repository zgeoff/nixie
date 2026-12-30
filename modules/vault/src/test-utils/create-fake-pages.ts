import type { StandInFill, createStandInBrowser } from '@heynixie/secrets/test-utils';
import invariant from 'tiny-invariant';
import type { PageField, PageView, VaultBrowser } from '../types.ts';

interface FakeLanding {
  readonly address: string;
  readonly hasMoved: boolean;
  readonly hasPasswordField: boolean;
}

interface FakePage {
  readonly viewID: string;

  // https://tide.example by default
  readonly origin?: string;
  readonly fields: readonly PageField[];
  readonly submits?: PageView['controls'];

  // What the page reads once it is filled, with {E2} where the value of a control shows.
  readonly text?: string;

  // Where the press leads: another page with no password field by default, the same page with its
  // field when only hasMoved is false, or null when nixie can't see it.
  // A function gives what it returns, over the default, after what it does.
  readonly landing?: Partial<FakeLanding> | null | (() => Promise<Partial<FakeLanding> | void>);

  // Controls that the page lost since the assistant read it.
  readonly missing?: readonly string[];

  // Runs once the controls are filled and before the press.
  readonly beforeSubmit?: () => void;
}

// The pages that the assistant read, over the browser that secrets hands values to. The view of a
// page is its own tab, and E9 submits its form.
export function createFakePages(
  browser: Pick<ReturnType<typeof createStandInBrowser>, 'goTo' | 'readText'>,
) {
  const pages = new Map<string, FakePage>();
  const views = new Map<string, PageView>();

  const cleared: (readonly string[])[] = [];

  const readPage = (view: PageView): FakePage => {
    const page = pages.get(view.tab);

    invariant(page !== undefined, 'the view is of a page');

    return page;
  };

  return {
    // The sites that the browser was asked to sign out of.
    cleared,
    show: (page: FakePage) => {
      const origin = page.origin ?? 'https://tide.example';

      pages.set(page.viewID, page);

      views.set(page.viewID, {
        tab: page.viewID,
        origin,
        host: new URL(origin).hostname,
        desktop: { type: 'safe.task', id: 'task-1' },
        picture: null,
        controls: [
          ...page.fields.map((field) => ({
            control: field.control,
            depth: field.depth,
            form: field.form,
            postsTo: null,
            point: null,
          })),
          ...(page.submits ?? [{ control: 'E9', depth: 0, form: 0, point: { x: 0.5, y: 0.75 } }]),
        ],
        fields: page.fields,
      });

      browser.goTo(page.viewID, {
        origin,
        text: page.text ?? '',
        ...(page.missing === undefined ? {} : { missing: page.missing }),
        ...(page.beforeSubmit === undefined ? {} : { beforeSubmit: page.beforeSubmit }),
      });
    },

    // Leaves the view of a page behind, as the next read of its tab does.
    close: (viewID: string) => {
      views.delete(viewID);
    },
    buildBrowser: (fill: StandInFill): VaultBrowser<PageView> => ({
      readView: (_wired, viewID) => Promise.resolve(views.get(viewID) ?? null),
      fillPage: (request) => fill(request),
      readLanding: async (view) => {
        const landing = readPage(view).landing;

        if (landing === null) {
          throw new Error('the browser closed');
        }

        const moved = {
          address: `${view.origin}/home`,
          hasMoved: true,
        };

        if (typeof landing === 'function') {
          const changed = await landing();

          return { ...moved, hasPasswordField: changed?.hasMoved === false, ...changed };
        }

        return { ...moved, hasPasswordField: landing?.hasMoved === false, ...landing };
      },
      viewType: 'safe.view',
      readPageCopy: (view) =>
        Promise.resolve(new TextEncoder().encode(`<p>${browser.readText(view.tab)}</p>`)),
      clearSite: (_wired, origins) => {
        cleared.push(origins);

        return Promise.resolve();
      },
    }),
  };
}
