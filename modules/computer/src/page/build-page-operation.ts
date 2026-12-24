import { refuse } from '@heynixie/kernel';
import type {
  ApplyTx,
  AttemptContext,
  Description,
  Effect,
  InvalidInput,
  Operation,
  Pin,
  ReadTx,
} from '@heynixie/kernel';
import { z } from 'zod';
import { DESKTOP_SUBJECT_TYPE } from '../constants.ts';
import { readControl } from '../state/read-control.ts';
import type { ComputerScope } from '../types.ts';
import { actIntent, readActIntent } from './act-intent.ts';
import type { ActIntent } from './act-intent.ts';
import { actRefusal } from './act-refusal.ts';
import type { ActRefusal } from './act-refusal.ts';
import { buildPageSend } from './build-page-send.ts';
import type { ActPlan, AskedPage, AskedSaved } from './build-page-send.ts';
import { pageView } from './page-view.ts';
import type { PageView } from './page-view.ts';
import type { ActRefused, PageSent } from './types.ts';

type PageCheckTx = Parameters<
  NonNullable<Operation<ComputerScope, unknown, PageView, ActRefusal>['check']>
>[1];

export interface PageReach {
  // The sites it acts on.
  readonly hosts: readonly string[];

  // Whether it changes anything on a site or on the desktop.
  readonly changesData: boolean;
  readonly effects?: readonly Effect[];
}

export interface PageOperation<Input extends object> {
  readonly description: string;
  readonly input: z.ZodType<Input>;
  readonly effects?: readonly Effect[];
  readonly pins?: Readonly<Partial<Record<keyof Input & string, Pin>>>;
  readonly content?: readonly (keyof Input & string)[];

  // own: the act may contact any site. last: it goes through the last act that did.
  readonly opens: 'last' | 'own';

  // While a person holds the desktop: a look runs, a wait goes once they hand it back, and anything
  // else is refused.
  readonly whileHeld: 'refused' | 'runs' | 'waits';
  readonly check?: (
    input: Input,
    tx: PageCheckTx,
  ) => Promise<InvalidInput | { kind: 'refused'; refusal: ActRefusal } | undefined>;
  readonly reach: (input: Input, tx: ReadTx<ComputerScope>) => Promise<PageReach>;
  readonly describe: (
    input: Input,
    tx: ReadTx<ComputerScope>,
  ) => Description | Promise<Description>;
  readonly readAsk: (
    context: AttemptContext<ComputerScope>,
    input: Input,
  ) => Promise<ActRefused | AskedPage | AskedSaved>;
  readonly as?: (input: Input) => 'controls' | 'text';
  readonly showsPicture?: true;
}

export const TAKEN_OVER_REFUSAL: ActRefusal = {
  kind: 'taken-over',
  message:
    '{{ owner.name }} holds the computer. You can still read pages, take pictures and read files.',
};

type PageIntent<Input> = ActIntent & { readonly input: Input };

// An act of the browser that answers with the page that follows it, saved as a view.
export function buildPageOperation<Input extends object>(
  plan: ActPlan,
  spec: PageOperation<Input>,
): Operation<ComputerScope, Input, PageView, ActRefusal, undefined, PageIntent<Input>, PageSent> {
  return {
    description: spec.description,
    input: spec.input,
    output: pageView,
    refusal: actRefusal,
    describeRefusal: (refusal) => refusal.message,
    recordsUse: ['computer.viewed', 'computer.opened', 'computer.files-changed'],
    ...(spec.effects === undefined ? {} : { effects: spec.effects }),
    ...(spec.pins === undefined ? {} : { pins: spec.pins }),
    content: spec.content ?? [],
    check: async (input, tx) => {
      const control = await readControl(tx);

      return control !== null && control.held_by !== null && spec.whileHeld === 'refused'
        ? refuse(TAKEN_OVER_REFUSAL)
        : spec.check?.(input, tx);
    },
    impact: async (input, tx) => {
      const reach = await spec.reach(input, tx);
      const control = await readControl(tx);

      return {
        changesData: reach.changesData,
        undoable: false,
        widensAccess: false,
        destinations: [...new Set(reach.hosts)].map((id) => ({ kind: 'host' as const, id })),
        contacts: spec.opens === 'own' ? 'any' : [],
        ...(reach.effects === undefined ? {} : { effects: reach.effects }),
        ...(control === null || spec.whileHeld === 'runs'
          ? {}
          : { uses: [{ type: DESKTOP_SUBJECT_TYPE, id: control.desktop_id }] }),
      };
    },
    describe: spec.describe,
    apply: async (tx: ApplyTx<ComputerScope, PageIntent<Input>>, input) =>
      tx.send({ ...(await readActIntent(tx)), input }),
    send: buildPageSend<PageIntent<Input>>(plan, {
      intent: z.object({ ...actIntent, input: spec.input }),
      opens: spec.opens,
      readAsk: (context, intent) => spec.readAsk(context, intent.input),
      as: (intent) => spec.as?.(intent.input) ?? 'controls',
      ...(spec.showsPicture === undefined ? {} : { showsPicture: spec.showsPicture }),
    }),
  };
}
