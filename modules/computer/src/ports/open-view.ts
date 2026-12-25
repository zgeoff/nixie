import { SendRefusedError } from '@heynixie/kernel';
import type { ActionID } from '@heynixie/kernel';
import { toTagged } from '@zgeoff/std';
import { connectDesktop, openWithLast } from '../session/open-desktop.ts';
import type { Desktop, DesktopPlan } from '../session/open-desktop.ts';
import type { BrowserView } from './types.ts';

export interface OpenedView {
  readonly desktop: Desktop;

  // the page that the view showed, as the guest names it
  readonly on: { readonly tab: string; readonly page: number };
}

// Opens the desktop for work on the page of a view. The caller closes it.
export async function openView(plan: DesktopPlan, view: BrowserView): Promise<OpenedView> {
  const opening = view.opening;

  if (opening === null) {
    throw new SendRefusedError('the page is closed, so open it again', { changed: 'nothing' });
  }

  const sandbox = await openWithLast(
    plan,
    opening.actionIDs.map((id) => toTagged<ActionID>(id)),
  );

  if (sandbox === 'none' || sandbox === null) {
    throw new SendRefusedError('the page is closed, so open it again', { changed: 'nothing' });
  }

  const desktop = await connectDesktop(plan, sandbox, {
    facts: opening.facts,

    // The next act or the worker notes that the sites are clear.
    onCleared: () => Promise.resolve(),
  });

  if (desktop.guest.guest !== view.guest) {
    await desktop[Symbol.asyncDispose]();

    throw new SendRefusedError('the page is closed, so open it again', { changed: 'nothing' });
  }

  const [tab = '', page = ''] = view.tab.split('.');

  return { desktop, on: { tab, page: Number(page) } };
}
