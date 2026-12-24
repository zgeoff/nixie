import type { AttemptContext, ReadTx } from '@heynixie/kernel';
import type { ActPlan, AskedPage } from '../page/build-page-send.ts';
import { findHeld } from '../page/find-held.ts';
import { findSiteHost } from '../page/find-site-host.ts';
import { refuseAct } from '../page/refuse-act.ts';
import { toActRefused } from '../page/to-act-refused.ts';
import { toPageName } from '../page/to-page-name.ts';
import type { ActRefused } from '../page/types.ts';
import { readView } from '../state/read-view.ts';
import type { SavedPage } from '../state/read-view.ts';
import type { ComputerScope } from '../types.ts';

type SavedControl = SavedPage['controls'][number];

// A control as the saved view shows it, which the card, the rules and the act all go by.
export interface PageTarget {
  readonly view: SavedPage;
  readonly control: SavedControl;

  // The page's host, and the one that a link leads to.
  readonly hosts: readonly string[];
}

export interface ControlInput {
  readonly viewID: string;
  readonly control: string;
}

export async function readPageTarget(
  tx: ReadTx<ComputerScope>,
  input: ControlInput,
): Promise<PageTarget | null> {
  const view = await readView(tx, input.viewID);

  const control =
    view?.kind === 'page'
      ? view.controls.find((candidate) => candidate.control === input.control)
      : undefined;

  if (view?.kind !== 'page' || control === undefined) {
    return null;
  }

  const hosts = [findSiteHost(view.address), findSiteHost(control.address ?? '')].filter(
    (host) => host !== null,
  );

  return { view, control, hosts: [...new Set(hosts)] };
}

export async function requirePageTarget(
  tx: ReadTx<ComputerScope>,
  input: ControlInput,
): Promise<PageTarget> {
  const target = await readPageTarget(tx, input);

  if (target === null) {
    throw new Error('an act reached a view or a control that its check refuses');
  }

  return target;
}

export async function checkPageTarget(tx: ReadTx<ComputerScope>, input: ControlInput) {
  const view = await readView(tx, input.viewID);

  if (view === null) {
    return refuseAct('no-page', 'That view is gone. Read the page again for a new one.');
  }

  if (view.kind !== 'page') {
    return refuseAct(
      'no-page',
      'That view shows the whole screen. Read the page for its controls.',
    );
  }

  return view.controls.some((candidate) => candidate.control === input.control)
    ? undefined
    : refuseAct('no-control', `The view has no control ${input.control}.`);
}

type OnControl = Pick<
  Extract<AskedPage['ask'], { kind: 'click' }>,
  'control' | 'expect' | 'page' | 'tab'
>;

type ControlAsk = (on: OnControl, withPicture: boolean) => AskedPage['ask'];

// What to ask of the browser for an act on the control, or why the page can't take it now.
export async function readControlAsk(
  plan: ActPlan,
  context: AttemptContext<ComputerScope>,
  input: ControlInput,
  buildAsk: ControlAsk,
): Promise<ActRefused | AskedPage> {
  const target = await context.read((tx) => readPageTarget(tx, input));

  if (target === null) {
    return toActRefused({ reason: 'changed', mayHaveActed: false });
  }

  const control = target.control;
  const view = target.view;
  const name = toPageName(view);
  const checks = plan.desktop.pageChecks;

  const ask = buildAsk(
    {
      tab: view.tab,
      page: view.page,
      control: control.control,
      expect: { role: control.role, name: control.name, address: control.address },
    },
    findHeld(checks, name, 'picture') === null,
  );

  return findHeld(checks, name, 'act') ?? { ask, view };
}

// The control on the card, marked on the picture when the page showed it.
export function describeTarget(target: PageTarget) {
  const control = target.control;
  const view = target.view;

  return [
    { label: 'Page', value: view.address },
    { label: 'Control', value: `${control.role} ${JSON.stringify(control.name)}` },
    ...(control.address === null ? [] : [{ label: 'Leads to', value: control.address }]),
    ...(view.pictureID === null
      ? []
      : [
          {
            label: 'Screen',
            file: { type: 'files.file', id: view.pictureID },
            ...(control.point === null ? {} : { point: control.point }),
          },
        ]),
  ];
}
