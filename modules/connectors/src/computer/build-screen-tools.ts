/* oxlint-disable max-lines -- the import of the tools definition area wraps onto 6 lines, which puts the file 4 over */
import { createHash } from 'node:crypto';
import type { JSONObject } from '@heynixie/log/records';
import { actionProposalLapseMs, buildActionHash } from '@heynixie/policy/action';
import type {
  DirectResult,
  Prepared,
  ToolDefinition,
  ToolResolveContext,
} from '@heynixie/tools/definition';
import type { ScreenAct, ScreenBinding } from '@heynixie/wire/computer';
import { z } from 'zod';
import type { ComputerState, ScreenPrepared } from './computer-state';
import { buildActionKey } from './computer-state';
import type { ComputerToolOptions } from './computer-tool-options';
import { filledTabNotes } from './filled-tab-notes';
import { isSameList } from './is-same-list';
import { pickScreenDestinations } from './pick-screen-destinations';
import { prepareScreenRead } from './prepare-screen-read';
import { refuseBlockedFocus } from './refuse-blocked-focus';
import {
  makeActionScans,
  refuseComputer,
  runComputerCall,
  sortCallResult,
} from './run-computer-call';
import { screenMessages } from './screen-messages';
import { fitPicture, showPicture } from './show-picture';
import { toFocusResult } from './to-focus-result';
import type { ComputerAttempt } from './types';

// The tools that look at and drive the whole desktop: a screenshot and a scroll run directly, and a
// click and typing are queued. Each result says which window has focus, and whether the user is
// watching.
export function buildScreenTools(
  options: ComputerToolOptions,
  state: ComputerState,
): readonly ToolDefinition[] {
  return [
    buildScreenshotTool(options),
    buildScrollTool(options),
    buildClickTool(options, state),
    buildTypeTool(options, state),
  ];
}

const readTimeoutMs = 30_000;

const screenNote = [
  ' For a web page, use the page tools first, such as computer.browser_read and ',
  'computer.browser_click, because page text costs far fewer tokens than a screenshot.',
].join('');

const focusSchema = {
  type: 'object',
  properties: {
    kind: { type: 'string', enum: ['browser', 'terminal', 'other'] },
    tab: { type: 'string' },
    url: { type: 'string' },
  },
  required: ['kind'],
  additionalProperties: false,
};

const pictureOutput = {
  type: 'object',
  properties: {
    width: { type: 'number' },
    height: { type: 'number' },
    focus: focusSchema,
    isWatched: { type: 'boolean' },
    isShown: { type: 'boolean' },
    refused: { type: 'object' },
  },
  additionalProperties: false,
};

const pictureResults = {
  width: 'untrusted',
  height: 'untrusted',
  focus: 'untrusted',
  isWatched: 'owner_data',
  isShown: 'owner_data',
  refused: 'untrusted',
} as const;

function buildScreenshotTool(options: ComputerToolOptions): ToolDefinition {
  return {
    name: 'computer.screenshot',
    description: [
      'Shows you a picture of your whole desktop, and names the window that has focus: a ',
      'browser tab, the terminal or another window. Use it before a screen click or typing, ',
      'and for what the page tools cannot reach, such as a dialog outside the page. The ',
      'desktop is 1280 by 800 pixels, and the result gives the picture size you see. When the ',
      'picture is narrower than 1280, multiply a point on it by 1280 divided by its width ',
      'before you click.',
      screenNote,
      filledTabNotes.screen,
    ].join(''),
    input: { type: 'object', properties: {}, additionalProperties: false },
    output: { ...pictureOutput },
    declaration: {
      effects: ['fetch'],
      destinations: [],
      amount: null,
      content: [],
      results: pictureResults,
    },
    execution: 'direct',
    prepare: (_input, context) => prepareScreenRead(options, context),
    run: async (_call, context) => {
      const outcome = await runComputerCall(options, {
        run: context.run,
        namedURL: null,
        timeoutMs: readTimeoutMs,
        request: { op: 'desktopShot' },
      });

      if (outcome.kind === 'refused' || outcome.reply.kind !== 'desktop') {
        return { status: 'ok', ...(outcome.kind === 'refused' ? outcome.result : unexpected()) };
      }

      const blocked = await refuseBlockedFocus(options, context.callSequence, outcome.reply.focus);

      if (blocked !== null) {
        return { status: 'ok', ...blocked };
      }

      return showPicture(options, context.run, {
        isDesktop: true,
        base64: outcome.reply.base64,
        result: {
          width: outcome.reply.width,
          height: outcome.reply.height,
          focus: toFocusResult(options, outcome.reply.focus),
          isWatched: options.computer.isWatched(),
        },
      });
    },
  };
}

function unexpected(): DirectResult {
  return refuseComputer('COMPUTER_FAILED', 'the computer answered with the wrong kind of reply');
}

const scrollArguments = z.object({ x: z.number(), y: z.number(), by: z.number() });

const pointInput = {
  x: {
    type: 'integer',
    description: 'The column of the point on the 1280 by 800 desktop, from 0 to 1279, such as 640.',
  },
  y: {
    type: 'integer',
    description: 'The row of the point on the 1280 by 800 desktop, from 0 to 799, such as 400.',
  },
};

function buildScrollTool(options: ComputerToolOptions): ToolDefinition {
  return {
    name: 'computer.screen_scroll',
    description: [
      'Turns the mouse wheel over a point of your desktop, and shows you the desktop after. ',
      'Use it to scroll a window the page tools cannot reach. For a browser tab, use ',
      'computer.browser_scroll. A point on the terminal is refused with USE_RUN.',
      screenNote,
      filledTabNotes.screen,
    ].join(''),
    input: {
      type: 'object',
      properties: {
        x: pointInput.x,
        y: pointInput.y,
        by: {
          type: 'integer',
          description:
            'Wheel steps, from 1 to 50 either way: positive scrolls down and negative up, ' +
            'such as -3.',
        },
      },
      required: ['x', 'y', 'by'],
      additionalProperties: false,
    },
    output: { ...pictureOutput },
    declaration: {
      effects: ['fetch'],
      destinations: [],
      amount: null,
      content: [],
      results: pictureResults,
    },
    execution: 'direct',
    prepare: (_input, context) => prepareScreenRead(options, context),
    run: async (call, context) => {
      const input = scrollArguments.parse(call.input);
      const refusal = refuseOutsideDisplay(input.x, input.y) ?? refuseWheelSteps(input.by);

      if (refusal !== null) {
        return { status: 'ok', ...refusal };
      }

      const outcome = await runComputerCall(options, {
        run: context.run,
        namedURL: null,
        timeoutMs: readTimeoutMs,
        request: { op: 'screenScroll', x: input.x, y: input.y, by: input.by },
      });

      if (outcome.kind === 'refused' || outcome.reply.kind !== 'screen') {
        return { status: 'ok', ...(outcome.kind === 'refused' ? outcome.result : unexpected()) };
      }

      const blocked = await refuseBlockedFocus(options, context.callSequence, outcome.reply.focus);

      if (blocked !== null) {
        return { status: 'ok', ...blocked };
      }

      const result = {
        focus: toFocusResult(options, outcome.reply.focus),
        isWatched: options.computer.isWatched(),
      };

      // the scroll happened, so a picture the desktop could not take leaves it done and unshown
      return outcome.reply.base64 === undefined
        ? { status: 'ok', result: { ...result, isShown: false } }
        : showPicture(options, context.run, {
            isDesktop: true,
            base64: outcome.reply.base64,
            result,
          });
    },
  };
}

// the desktop's size, which a screen point is measured on
const displayWidth = 1280;
const displayHeight = 800;

function refuseOutsideDisplay(x: number, y: number): DirectResult | null {
  const isInside =
    Number.isInteger(x) &&
    Number.isInteger(y) &&
    x >= 0 &&
    x < displayWidth &&
    y >= 0 &&
    y < displayHeight;

  return isInside
    ? null
    : refuseComputer(
        'BAD_POINT',
        `the point is outside the screen: x is 0 to ${String(displayWidth - 1)} and y is 0 to ${String(displayHeight - 1)}`,
      );
}

const maxWheelSteps = 50;

function refuseWheelSteps(by: number): DirectResult | null {
  return Number.isInteger(by) && Math.abs(by) >= 1 && Math.abs(by) <= maxWheelSteps
    ? null
    : refuseComputer(
        'BAD_STEPS',
        `by is a whole number of wheel steps, 1 to ${String(maxWheelSteps)} in either direction`,
      );
}

const queuedNote = [
  " It waits for {{ owner.name }}'s review unless an allow rule covers the site. It then runs ",
  'against the window it was asked about, and another window there by then refuses it with ',
  'SCREEN_CHANGED. On the terminal it is refused with USE_RUN, so use computer.run, and on ',
  "the browser's address bar, tabs or window controls with USE_BROWSER_OPEN, so use the ",
  'browser tools. The result names the window that has focus, and shows you the desktop ',
  'after the act.',
].join('');

const actOutput = {
  type: 'object',
  properties: {
    focus: focusSchema,
    isWatched: { type: 'boolean' },
    isShown: { type: 'boolean' },
    refused: { type: 'object' },
  },
  additionalProperties: false,
};

const actResults = {
  focus: 'untrusted',
  isWatched: 'owner_data',
  isShown: 'owner_data',
  refused: 'untrusted',
} as const;

const clickArguments = z.object({
  x: z.number(),
  y: z.number(),
  button: z.enum(['left', 'right']),
});

function buildClickTool(options: ComputerToolOptions, state: ComputerState): ToolDefinition {
  return {
    name: 'computer.screen_click',
    description: [
      'Clicks a point of your desktop with the left or the right button. Use it for what the ',
      'page tools cannot reach, after a computer.screenshot shows where to click. Scale a ',
      'point from a picture narrower than 1280 as computer.screenshot says.',
      screenNote,
      filledTabNotes.screen,
      queuedNote,
    ].join(''),
    input: {
      type: 'object',
      properties: {
        x: pointInput.x,
        y: pointInput.y,
        button: {
          type: 'string',
          enum: ['left', 'right'],
          description: 'The mouse button: left for a usual click, right for a menu.',
        },
      },
      required: ['x', 'y', 'button'],
      additionalProperties: false,
    },
    output: actOutput,
    declaration: {
      effects: ['send'],
      destinations: [],
      requiresDestination: true,
      amount: null,
      content: [],
      results: actResults,
    },
    execution: 'queued',
    prepare: (input, context) => {
      const parsed = clickArguments.parse(input);
      const refusal = refuseOutsideDisplay(parsed.x, parsed.y);

      return refusal === null
        ? prepareScreenAct(options, state, {
            tool: 'computer.screen_click',
            input,
            context,
            act: { kind: 'click', x: parsed.x, y: parsed.y, button: parsed.button },
          })
        : Promise.resolve(refusal);
    },
    run: () =>
      Promise.resolve({ status: 'error', message: 'computer.screen_click runs only queued' }),
  };
}

const prepareTimeoutMs = 30_000;

interface ScreenPreparation {
  readonly tool: string;
  readonly input: JSONObject;
  readonly context: ToolResolveContext;
  readonly act: ScreenAct;
}

// Reads the window the act would land on, which becomes the binding the action runs against and,
// for a browser tab, the destination. The guest refuses an act it would never run, so the owner is
// not asked about it. It keeps the sandbox awake until the action runs or its approval lapses.
async function prepareScreenAct(
  options: ComputerToolOptions,
  state: ComputerState,
  preparation: ScreenPreparation,
): Promise<DirectResult | (Prepared & { readonly expectWindow: JSONObject })> {
  const outcome = await runComputerCall(options, {
    run: preparation.context.run,
    namedURL: null,
    timeoutMs: prepareTimeoutMs,
    request: { op: 'screenBind', act: preparation.act },
  });

  if (outcome.kind === 'refused') {
    return outcome.result;
  }

  if (outcome.reply.kind !== 'screen-target') {
    return unexpected();
  }

  const binding = outcome.reply.target;
  const key = buildActionKey(preparation.tool, preparation.input);

  const picture =
    preparation.act.kind === 'click' && outcome.reply.base64 !== undefined
      ? await fitPicture(options, outcome.reply.base64)
      : null;

  // The card of a click shows the desktop as it was when the call was prepared. The picture is
  // stored with the call, and its digest is part of the window the action hash covers, so a call
  // prepared against a changed screen is a new question.
  const expectWindow = {
    ...toBindingObject(binding),
    ...(picture === null
      ? {}
      : { picture: createHash('sha256').update(picture.bytes).digest('hex') }),
  };

  const kept = (state.screens.get(key) ?? []).filter(
    (entry) => JSON.stringify(entry.expectWindow) !== JSON.stringify(expectWindow),
  );

  state.screens.set(key, [
    ...kept,
    { binding, expectWindow, epoch: options.computer.takeover.epoch() },
  ]);

  state.holds.get(key)?.();
  state.holds.set(key, options.computer.hold(actionProposalLapseMs));

  return {
    destinations: pickScreenDestinations(binding),
    expectWindow,
    ...(picture === null ? {} : { attachments: [new Uint8Array(picture.bytes)] }),
  };
}

function toBindingObject(binding: ScreenBinding): JSONObject {
  return {
    windowID: binding.windowID,
    kind: binding.kind,
    ...(binding.tab === undefined ? {} : { tab: binding.tab }),
    ...(binding.url === undefined ? {} : { url: binding.url }),
  };
}

const maxTypedChars = 1000;

const typeArguments = z.object({
  text: z.string().min(1).max(maxTypedChars).optional(),
  keys: z.string().min(1).optional(),
});

function buildTypeTool(options: ComputerToolOptions, state: ComputerState): ToolDefinition {
  return {
    name: 'computer.screen_type',
    description: [
      'Types text or presses one key chord in the window that has focus on your desktop. Use ',
      'it for what the page tools cannot reach, after a screen click puts focus where you ',
      'want it. For a field of a web page, use computer.browser_fill. A chord that moves ',
      'focus to the address bar or opens a tab or a window, such as ctrl+l or ctrl+t, is ',
      'refused with USE_BROWSER_OPEN.',
      screenNote,
      filledTabNotes.screen,
      queuedNote,
    ].join(''),
    input: {
      type: 'object',
      properties: {
        text: {
          type: 'string',
          minLength: 1,
          maxLength: maxTypedChars,
          description: `The text to type, up to ${String(maxTypedChars)} characters, such as "Dear Sam,". Pass text or keys, not both.`,
        },
        keys: {
          type: 'string',
          minLength: 1,
          description:
            'One key chord, in lowercase joined by +, such as enter, shift+tab or ctrl+a. Pass ' +
            'text or keys, not both.',
        },
      },
      oneOf: [{ required: ['text'] }, { required: ['keys'] }],
      additionalProperties: false,
    },
    output: actOutput,
    declaration: {
      effects: ['send'],
      destinations: [],
      requiresDestination: true,
      amount: null,
      content: ['text'],
      results: actResults,
    },
    execution: 'queued',
    prepare: (input, context) => {
      const act = readTypeAct(typeArguments.parse(input));

      return act === null
        ? Promise.resolve(
            refuseComputer('BAD_INPUT', 'give exactly one of text or keys, and not both'),
          )
        : prepareScreenAct(options, state, { tool: 'computer.screen_type', input, context, act });
    },
    run: () =>
      Promise.resolve({ status: 'error', message: 'computer.screen_type runs only queued' }),
  };
}

function readTypeAct(input: z.infer<typeof typeArguments>): ScreenAct | null {
  if (input.text !== undefined && input.keys === undefined) {
    return { kind: 'text', text: input.text };
  }

  return input.keys !== undefined && input.text === undefined
    ? { kind: 'keys', keys: input.keys }
    : null;
}

// The attempt of a queued click or type: the same act against the window it was prepared for. A
// restart loses the binding, and then the act refuses, never running against a screen nobody saw.
// The binding stays until the act reaches a terminal outcome, so a busy computer can be retried.
export async function runScreenAct(
  options: ComputerToolOptions,
  state: ComputerState,
  attempt: ComputerAttempt,
): Promise<DirectResult> {
  const key = buildActionKey(attempt.tool, attempt.arguments);
  const prepared = findPrepared(state.screens.get(key) ?? [], attempt);

  if (prepared === undefined) {
    return refuseComputer('SCREEN_CHANGED', screenMessages.restarted);
  }

  const result =
    prepared.epoch === options.computer.takeover.epoch()
      ? await runPreparedAct(options, attempt, prepared)
      : refuseComputer('SCREEN_CHANGED', screenMessages.held);

  if (result.refusalCode === 'BUSY' || result.refusalCode === 'COMPUTER_MOVING') {
    return result;
  }

  const rest = (state.screens.get(key) ?? []).filter((entry) => entry !== prepared);

  if (rest.length === 0) {
    state.screens.delete(key);
    state.holds.get(key)?.();
    state.holds.delete(key);
  } else {
    state.screens.set(key, rest);
  }

  return result;
}

// The entry whose window the owner's answer covers: the action hash names the window and the
// picture the call was prepared against, so a changed screen finds no entry.
function findPrepared(
  entries: readonly ScreenPrepared[],
  attempt: ComputerAttempt,
): ScreenPrepared | undefined {
  return entries.find(
    (entry) =>
      buildActionHash({
        tool: attempt.tool,
        input: attempt.arguments,
        destinations: attempt.destinations,
        deadlineAt: attempt.deadlineAt,
        expectWindow: entry.expectWindow,
      }) === attempt.actionHash,
  );
}

async function runPreparedAct(
  options: ComputerToolOptions,
  attempt: ComputerAttempt,
  prepared: ScreenPrepared,
): Promise<DirectResult> {
  const binding = prepared.binding;

  if (!isSameList(pickScreenDestinations(binding), attempt.destinations)) {
    return refuseComputer(
      'SCREEN_CHANGED',
      'the window this call was prepared for is not the one that was allowed',
    );
  }

  const act =
    attempt.tool === 'computer.screen_click'
      ? readClickAct(clickArguments.parse(attempt.arguments))
      : readTypeAct(typeArguments.parse(attempt.arguments));

  if (act === null) {
    return refuseComputer('BAD_INPUT', 'give exactly one of text or keys, and not both');
  }

  const called = await options.computer.call({
    timeoutMs: 60_000,
    ...makeActionScans(options),
    request: { op: 'screenAct', binding, act },
  });

  const outcome = sortCallResult(called);

  if (outcome.kind === 'refused') {
    return outcome.result;
  }

  if (outcome.reply.kind !== 'screen') {
    return unexpected();
  }

  const picture =
    outcome.reply.base64 === undefined ? null : await fitPicture(options, outcome.reply.base64);

  // the act ran either way; isShown says whether a picture of the desktop follows it
  return {
    result: {
      focus: toFocusResult(options, outcome.reply.focus),
      isWatched: options.computer.isWatched(),
      isShown: picture !== null,
    },
    ...(picture === null ? {} : { images: [picture] }),
  };
}

function readClickAct(input: z.infer<typeof clickArguments>): ScreenAct {
  return { kind: 'click', x: input.x, y: input.y, button: input.button };
}
