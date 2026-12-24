import type { Files } from '@heynixie/files';
import { invalid } from '@heynixie/kernel';
import type { AttemptContext } from '@heynixie/kernel';
import { z } from 'zod';
import { findHeld } from '../act/find-held.ts';
import { refuseAct } from '../act/refuse-act.ts';
import { toPageName } from '../act/to-page-name.ts';
import type { ActRefused } from '../act/types.ts';
import { PART_CHARACTERS } from '../constants.ts';
import { buildPageOperation } from '../page/build-page-operation.ts';
import type { ActPlan, AskedPage, AskedSaved } from '../page/build-page-operation.ts';
import { collectTextParts } from '../page/collect-text-parts.ts';
import { findSiteHost } from '../page/find-site-host.ts';
import { formatPageText } from '../page/format-page-text.ts';
import { toSiteDenied } from '../page/run-page-ask.ts';
import { readTab } from '../state/read-tab.ts';
import { readView } from '../state/read-view.ts';
import type { ComputerScope } from '../types.ts';
import { SLEEP_NOTE, browserInput } from './browser-input.ts';
import { checkTab, readTabHosts } from './read-tab-ask.ts';

const input = z.strictObject({
  tabID: browserInput.tabID.optional().describe('The open tab to read as it is now, such as t2.'),
  viewID: browserInput.viewID
    .optional()
    .describe('A view to read another part of, as it was saved. Pass it in place of tabID.'),
  part: z.int().min(1).optional().describe('The part of the view to read, from 1.'),
  as: z
    .enum(['text', 'controls'])
    .optional()
    .describe(
      'controls, the default, marks each control in the words, such as [E4 textbox "Name"]. text gives the words alone.',
    ),
});

type ReadInput = z.infer<typeof input>;

const DESCRIPTION =
  'Reads what an open tab shows now, and returns a view of it. Use it after a page changed by itself, or for a tab that somebody else opened. With a viewID and a part, it gives another part of a long view.';

export function buildBrowserRead(plan: ActPlan) {
  return buildPageOperation<ReadInput>(plan, {
    description: `${DESCRIPTION}${SLEEP_NOTE}`,
    input,
    opens: 'last',
    whileHeld: 'runs',
    check: async (asked, tx) => {
      if ((asked.tabID === undefined) === (asked.viewID === undefined)) {
        return invalid([], 'pass a tabID, or a viewID with a part, and not both');
      }

      if (asked.tabID !== undefined) {
        return asked.part === undefined
          ? checkTab(tx, asked.tabID)
          : invalid('part', 'a part belongs to a viewID');
      }

      const view = await readView(tx, asked.viewID ?? '');

      return view?.kind === 'page'
        ? undefined
        : refuseAct('no-page', 'There is no such view of a page. Read the tab again.');
    },
    reach: async (asked, tx) => {
      if (asked.tabID !== undefined) {
        return { hosts: await readTabHosts(tx, asked.tabID), changesData: false };
      }

      const view = await readView(tx, asked.viewID ?? '');

      const host = view?.kind === 'page' ? findSiteHost(view.address) : null;

      return { hosts: host === null ? [] : [host], changesData: false };
    },
    describe: (asked) => ({
      sentence:
        asked.tabID === undefined
          ? 'Read another part of a page that the computer saved'
          : `Read the page in tab ${asked.tabID} of the computer's browser`,
      fields: [],
    }),
    as: (asked) => asked.as ?? 'controls',
    readAsk: (context, asked) =>
      asked.tabID === undefined
        ? readSavedPart(plan.files, context, asked)
        : readTabNow(plan, context, asked.tabID),
  });
}

// A part of a view as it was saved, which the site's rule may deny since.
async function readSavedPart(
  files: Files,
  context: AttemptContext<ComputerScope>,
  asked: ReadInput,
): Promise<ActRefused | AskedSaved> {
  if (asked.viewID === undefined) {
    return buildRefused('no-page', 'Name a view, or a tab.');
  }

  const viewID = asked.viewID;

  const view = await context.read((tx) => readView(tx, viewID));

  const text =
    view?.kind === 'page' && view.textID !== null
      ? await files.readBytes(context, view.textID)
      : null;

  if (view?.kind !== 'page' || text?.kind !== 'read') {
    return buildRefused('no-page', 'The view is gone. Read the tab again.');
  }

  if (findSiteHost(view.address) !== null) {
    const ruling = await context.checkDestination(view.address);

    if (ruling.kind === 'deny') {
      return toSiteDenied(ruling.reason);
    }
  }

  const parts = collectTextParts(new TextDecoder().decode(text.bytes), PART_CHARACTERS);
  const part = asked.part ?? 1;
  const words = parts[part - 1];

  if (words === undefined) {
    return buildRefused('missing', `The view has ${String(parts.length)} parts.`);
  }

  return {
    saved: {
      viewID,
      tabID: view.tab,
      address: view.address,
      title: view.title,
      text: formatPageText(words, view.controls, asked.as ?? 'controls'),
      part,
      parts: parts.length,
    },
  };
}

function buildRefused(reason: ActRefused['reason'], message: string): ActRefused {
  return { kind: 'refused', reason, message, page: null };
}

async function readTabNow(
  plan: ActPlan,
  context: AttemptContext<ComputerScope>,
  tabID: string,
): Promise<AskedPage> {
  const tab = await context.read((tx) => readTab(tx, tabID));

  const name = tab?.view === null || tab === null ? tabID : toPageName(tab.view);

  return {
    ask: {
      kind: 'read',
      tab: tabID,
      withPicture: findHeld(plan.desktop.pageChecks, name, 'picture') === null,
    },
    view: null,
  };
}
