import type { JSONObject } from '@heynixie/log/records';
import { actionProposalLapseMs } from '@heynixie/policy/action';
import { defineTool } from '@heynixie/tools/definition';
import type {
  DirectResult,
  Prepared,
  ToolDefinition,
  ToolResolveContext,
} from '@heynixie/tools/definition';
import { z } from 'zod';
import { buildIdleNote } from './build-idle-note';
import { computerInputSchema } from './computer-input-schema';
import type { ComputerState } from './computer-state';
import { buildActionKey } from './computer-state';
import type { ComputerToolOptions } from './computer-tool-options';
import { filledTabNotes } from './filled-tab-notes';
import { findURLHost } from './find-url-host';
import { buildChallengeField } from './handover/build-challenge-field';
import type { ClickReach } from './pick-click-reach';
import { pickClickReach } from './pick-click-reach';
import { refuseTabGone } from './refuse-tab-gone';
import type { ComputerOutcome } from './run-computer-call';
import {
  makeActionScans,
  refuseComputer,
  runComputerCall,
  sortCallResult,
} from './run-computer-call';
import type { ComputerAttempt } from './types';

const queuedNote = [
  ' A tab that moved to another URL before it runs refuses it with PAGE_CHANGED. The result ',
  'holds the page text after the act, with fresh control IDs. When the page the act lands on ',
  'shows a CAPTCHA, challenge says so, and reading the tab again can clear it; computer.handover ',
  'leaves it for {{ owner.name }} to solve.',
].join('');

const actOutput = z.strictObject({
  tab: z.string().exactOptional(),
  url: z.string().exactOptional(),
  status: z.number().exactOptional(),
  title: z.string().exactOptional(),
  text: z.string().exactOptional(),
  isDiskNew: z.boolean().exactOptional(),
  challenge: z.string().exactOptional(),
  refused: z.looseObject({}).exactOptional(),
});

const actResults = {
  tab: 'owner_data',
  url: 'untrusted',
  status: 'untrusted',
  title: 'untrusted',
  text: 'untrusted',
  isDiskNew: 'owner_data',
  challenge: 'owner_data',
  refused: 'untrusted',
} as const;

// The tools that change a page: fill and click. Each is queued, and its destination is the host
// the tab shows when the call is prepared.
export function buildBrowserActTools(
  options: ComputerToolOptions,
  state: ComputerState,
): readonly ToolDefinition[] {
  return [
    defineTool({
      name: 'computer.browser_fill',
      description: [
        'Types a value into one control of an open tab, such as a search box or a form field, ',
        'and can press Enter to submit its form. Use it to fill in a page in your browser. A ',
        'form that posts to another site is refused with CROSS_ORIGIN_SUBMIT.',
        filledTabNotes.tab,
        queuedNote,
        buildIdleNote(options.computer.idleMs),
      ].join(''),
      input: z.strictObject({
        tab: computerInputSchema.tab,
        element: computerInputSchema.element,
        value: z
          .string()
          .describe(
            'The text that replaces what the control holds, such as "Brighton", or "" to clear it.',
          ),
        submit: z
          .boolean()
          .exactOptional()
          .describe(
            'true presses Enter in the control after it is filled, to submit its form. Leave ' +
              'it out to only fill it.',
          ),
      }),
      output: actOutput,
      declaration: {
        effects: ['send'],
        destinations: [],
        requiresDestination: true,
        amount: null,
        content: ['value'],
        results: actResults,
      },
      execution: 'queued',
      prepare: (input, context) =>
        prepareAct(options, state, { tool: 'computer.browser_fill', input, context }),
      run: () =>
        Promise.resolve({ status: 'error', message: 'computer.browser_fill runs only queued' }),
    }),
    defineTool({
      name: 'computer.browser_click',
      description: [
        'Clicks one control of an open tab, such as a link, a button or a checkbox. Use it to ',
        'move through a site in your browser. To save a file that a link downloads, use ',
        'computer.browser_download. A submit button whose form posts to another site is ',
        'refused with CROSS_ORIGIN_SUBMIT.',
        filledTabNotes.tab,
        queuedNote,
        buildIdleNote(options.computer.idleMs),
      ].join(''),
      input: z.strictObject({ tab: computerInputSchema.tab, element: computerInputSchema.element }),
      output: actOutput,
      declaration: {
        effects: ['fetch'],
        destinations: [],
        requiresDestination: true,
        amount: null,
        content: [],
        results: actResults,
      },
      execution: 'queued',
      prepare: (input, context) =>
        prepareAct(options, state, { tool: 'computer.browser_click', input, context }),
      run: () =>
        Promise.resolve({ status: 'error', message: 'computer.browser_click runs only queued' }),
    }),
  ];
}

interface ActPreparation {
  readonly tool: string;
  readonly input: JSONObject;
  readonly context: ToolResolveContext;
}

const prepareTimeoutMs = 30_000;

// Reads the tab's URL, which becomes the destination and the URL the action expects, and keeps the
// browser awake until the action runs or its approval lapses.
const clickArguments = z.object({ tab: z.string().min(1), element: z.string().min(1) });

async function prepareAct(
  options: ComputerToolOptions,
  state: ComputerState,
  preparation: ActPreparation,
): Promise<DirectResult | Prepared> {
  const tab = z.object({ tab: z.string() }).parse(preparation.input).tab;
  const guestTab = options.computer.tabs.find(tab);

  if (guestTab === null) {
    return refuseTabGone(options, tab);
  }

  const outcome = await runComputerCall(options, {
    run: preparation.context.run,
    namedURL: null,
    timeoutMs: prepareTimeoutMs,
    request: { op: 'read', tab: guestTab, mode: 'text' },
  });

  if (outcome.kind === 'refused') {
    return outcome.result;
  }

  if (outcome.reply.kind !== 'page') {
    return refuseComputer('COMPUTER_FAILED', 'the browser answered with the wrong kind of reply');
  }

  const url = outcome.reply.page.url;
  const key = buildActionKey(preparation.tool, preparation.input);
  const host = findURLHost(url);

  if (preparation.tool !== 'computer.browser_click') {
    state.expectations.set(key, url);
    state.holds.get(key)?.();
    state.holds.set(key, options.computer.hold(actionProposalLapseMs));

    return { destinations: host === null ? [] : [host], expectURL: url };
  }

  const element = clickArguments.parse(preparation.input).element;

  const elementOutcome = await runComputerCall(options, {
    run: preparation.context.run,
    namedURL: null,
    timeoutMs: prepareTimeoutMs,
    request: { op: 'element', tab: guestTab, element },
  });

  const reach = pickClickOutcome(elementOutcome, url);

  if (!('destinations' in reach)) {
    return reach;
  }

  state.expectations.set(key, url);

  const earlier = state.clicks.get(key);
  const isAgreed = earlier === undefined || earlier === reach.isPlainLink;
  const click = isAgreed ? reach.isPlainLink : 'changed';

  state.clicks.set(key, click);
  state.holds.get(key)?.();
  state.holds.set(key, options.computer.hold(actionProposalLapseMs));

  return {
    destinations: [...reach.destinations],

    // A plain link only loads a page. Any other control loads a page and acts on it, so a rule on
    // either effect catches it.
    ...(reach.isPlainLink ? {} : { effects: ['fetch' as const, 'send' as const] }),
    expectURL: url,
  };
}

// The reach of a click from the guest's answer about the control, or the refusal that ends the call.
function pickClickOutcome(outcome: ComputerOutcome, tabURL: string): ClickReach | DirectResult {
  if (outcome.kind === 'refused') {
    return outcome.result;
  }

  return outcome.reply.kind === 'element'
    ? pickClickReach(outcome.reply.element, tabURL)
    : refuseComputer('COMPUTER_FAILED', 'the browser answered with the wrong kind of reply');
}

const fillArguments = z.object({
  tab: z.string().min(1),
  element: z.string().min(1),
  value: z.string(),
  submit: z.boolean().optional(),
});

// The attempt of a queued fill or click: the same call against the page it was prepared for.
export async function runBrowserAct(
  options: ComputerToolOptions,
  state: ComputerState,
  attempt: ComputerAttempt,
): Promise<DirectResult> {
  const key = buildActionKey(attempt.tool, attempt.arguments);
  const expectURL = state.expectations.get(key);

  state.holds.get(key)?.();
  state.holds.delete(key);

  const tab = z.object({ tab: z.string() }).parse(attempt.arguments).tab;
  const guestTab = options.computer.tabs.find(tab);

  if (guestTab === null) {
    return refuseTabGone(options, tab);
  }

  if (expectURL === undefined) {
    return refuseComputer(
      'PAGE_CHANGED',
      'nixie restarted since the call was prepared, so it cannot tell the page is the same',
    );
  }

  const changed =
    attempt.tool === 'computer.browser_click'
      ? await refuseChangedClick(options, state, { attempt, guestTab, expectURL, key })
      : null;

  if (changed !== null) {
    state.expectations.delete(key);
    state.clicks.delete(key);

    return changed;
  }

  const acts =
    attempt.tool === 'computer.browser_fill'
      ? fillActs(fillArguments.parse(attempt.arguments))
      : clickActs(clickArguments.parse(attempt.arguments));

  const outcome = await options.computer.call({
    timeoutMs: 60_000,
    ...makeActionScans(options),
    request: { op: 'act', tab: guestTab, expectURL, ...acts },
  });

  state.expectations.delete(key);
  state.clicks.delete(key);

  const sorted = sortCallResult(outcome);

  if (sorted.kind === 'refused') {
    return sorted.result;
  }

  if (sorted.reply.kind !== 'page') {
    return refuseComputer('COMPUTER_FAILED', 'the browser did not answer the act with a page');
  }

  return {
    result: {
      tab,
      url: sorted.reply.page.url,
      status: sorted.reply.page.status,
      title: sorted.reply.page.title,
      text: sorted.reply.page.text,
      isDiskNew: sorted.reply.isDiskNew,
      ...buildChallengeField(sorted.reply.challenge, sorted.challengeReason),
    },
  };
}

function fillActs(input: z.infer<typeof fillArguments>) {
  return {
    acts: [{ kind: 'fill' as const, element: input.element, value: input.value }],
    submit: input.submit ?? false,
  };
}

function clickActs(input: z.infer<typeof clickArguments>) {
  return { acts: [{ kind: 'click' as const, element: input.element }], submit: false };
}

interface ClickRecheck {
  readonly attempt: ComputerAttempt;
  readonly guestTab: string;
  readonly expectURL: string;
  readonly key: string;
}

// A click runs only when its control still reaches what the owner allowed: a link that became a
// button, or one that now points to another host, is a new question.
async function refuseChangedClick(
  options: ComputerToolOptions,
  state: ComputerState,
  recheck: ClickRecheck,
): Promise<DirectResult | null> {
  const element = clickArguments.parse(recheck.attempt.arguments).element;

  const reply = await options.computer.call({
    timeoutMs: prepareTimeoutMs,
    ...makeActionScans(options),
    request: { op: 'element', tab: recheck.guestTab, element },
  });

  const reach = pickClickOutcome(sortCallResult(reply), recheck.expectURL);

  if (!('destinations' in reach)) {
    return reach;
  }

  const isSame =
    reach.isPlainLink === state.clicks.get(recheck.key) &&
    reach.destinations.length === recheck.attempt.destinations.length &&
    reach.destinations.every((host, index) => host === recheck.attempt.destinations[index]);

  return isSame
    ? null
    : refuseComputer(
        'PAGE_CHANGED',
        'the control this call was prepared for reaches somewhere else now, so it was not clicked',
      );
}
