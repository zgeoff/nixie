import type { GuestAsk } from '@heynixie/computer-wire';
import type { Description, InvalidInput, Pin } from '@heynixie/kernel';
import type { z } from 'zod';
import type { ActRefusal } from '../act/act-refusal.ts';
import { buildActOperation } from '../act/build-act-operation.ts';
import { buildRefused } from '../act/refuse-act.ts';
import type { FrontWindow } from '../state/view-payload.ts';
import {
  checkScreenTarget,
  formatHeldSince,
  readScreenTarget,
  requireScreenTarget,
} from './read-screen-target.ts';
import type { ScreenTarget } from './read-screen-target.ts';
import { runScreenAsk } from './run-screen-ask.ts';
import type { ScreenAsk, ScreenPlan } from './run-screen-ask.ts';
import { screenView } from './screen-view.ts';
import { writeScreen } from './write-screen.ts';

export interface ScreenAct<Input extends { readonly viewID: string }> {
  readonly description: string;
  readonly input: z.ZodType<Input>;
  readonly pins?: Readonly<Partial<Record<keyof Input & string, Pin>>>;
  readonly content?: readonly (keyof Input & string)[];

  // A scroll only looks, so nobody is asked, and it changes nothing under a person's hands.
  readonly isLook: boolean;

  // Refuses what the guest would never do, so nobody is asked about it.
  readonly check?: (
    input: Input,
    front: FrontWindow,
  ) => InvalidInput | { readonly kind: 'refused'; readonly refusal: ActRefusal } | undefined;
  readonly describe: (input: Input, target: ScreenTarget) => Description;
  readonly buildAsk: (input: Input, expect: Parameters<ScreenAsk['buildAsk']>[0]) => GuestAsk;
}

// An act on whatever window is in front, decided on a view of the screen.
export function buildScreenAct<Input extends { readonly viewID: string }>(
  plan: ScreenPlan,
  act: ScreenAct<Input>,
) {
  return buildActOperation({
    description: act.description,
    input: act.input,
    output: screenView,
    ...(act.isLook ? {} : { effects: ['computer.screen-act', 'computer.window-act'] as const }),
    ...(act.pins === undefined ? {} : { pins: act.pins }),
    ...(act.content === undefined ? {} : { content: act.content }),
    opens: 'last',
    whileHeld: act.isLook ? 'refused' : 'waits',
    check: async (input, tx) => {
      const fault = await checkScreenTarget(tx, input.viewID, plan.ownerName);

      if (fault !== undefined) {
        return fault;
      }

      const target = await requireScreenTarget(tx, input.viewID);

      return act.check?.(input, target.view.front);
    },
    reach: async (input, tx) => {
      const target = await requireScreenTarget(tx, input.viewID);

      return {
        hosts: target.host === null ? [] : [target.host],
        changesData: !act.isLook,
        ...(act.isLook ? {} : { effects: [target.effect] }),
      };
    },
    describe: async (input, tx) => {
      const target = await requireScreenTarget(tx, input.viewID);

      return act.describe(input, target);
    },
    attempt: async (context, input) => {
      const target = await context.read((tx) => readScreenTarget(tx, input.viewID));

      if (target === null) {
        return buildRefused('screen-changed', 'That view is gone. Take a new screenshot.');
      }

      return target.wasHeldSince
        ? buildRefused('screen-changed', formatHeldSince(plan.ownerName))
        : runScreenAsk(plan, context, {
            view: target.view,
            buildAsk: (expect) => act.buildAsk(input, expect),
          });
    },
    write: (tx, written) => writeScreen(tx, plan, written.value),
  });
}

// Where an act on the screen lands, with the point marked on the picture that it was decided on.
export function describeScreen(
  target: ScreenTarget,
  point: { readonly x: number; readonly y: number } | null,
) {
  const front = target.view.front;

  return [
    front.kind === 'browser'
      ? { label: 'Page', value: front.address }
      : { label: 'Window', value: front.kind === 'other' ? front.title : 'the terminal' },
    ...(target.view.pictureID === null
      ? []
      : [
          {
            label: 'Screen',
            file: { type: 'files.file', id: target.view.pictureID },
            ...(point === null ? {} : { point }),
          },
        ]),
  ];
}

// What a card calls the window.
export function nameTarget(target: ScreenTarget): string {
  return target.host ?? 'a window that shows no site';
}
