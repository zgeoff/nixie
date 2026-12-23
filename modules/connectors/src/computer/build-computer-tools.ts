import type { JSONObject } from '@heynixie/log/records';
import { scrubJSONObject } from '@heynixie/tools/definition';
import type { DirectResult, ToolDefinition, ToolOutcome } from '@heynixie/tools/definition';
import { z } from 'zod';
import type { ActionConnector, ProviderResponse } from '../types';
import { buildBrowserActTools, runBrowserAct } from './build-browser-act-tools';
import { buildBrowserLoadTools } from './build-browser-load-tools';
import { buildBrowserReadTools } from './build-browser-read-tools';
import { buildScreenTools, runScreenAct } from './build-screen-tools';
import { buildShellTools, runShellCommand } from './build-shell-tools';
import type { ComputerState } from './computer-state';
import { buildComputerState } from './computer-state';
import type { ComputerToolOptions } from './computer-tool-options';
import { buildHandoverTools } from './handover/build-handover-tools';
import { refuseComputer, refuseUntilMoved } from './run-computer-call';
import type { Computer } from './start-computer';
import type { ComputerAttempt } from './types';

export interface ComputerTools {
  readonly tools: readonly ToolDefinition[];

  // runs the queued tools: browser_fill, browser_click, screen_click, screen_type and run, and
  // settles an old name
  readonly connector: ActionConnector;

  // opens a watch of the desktop for a socket of a device session
  readonly watch: Computer['watch'];

  // starts a needed move of the disk in the background
  readonly startMove: Computer['startMove'];

  // stops a background move and waits for it to end
  readonly endMove: Computer['endMove'];

  // the hold that a device session takes on the desktop and gives back
  readonly takeover: Computer['takeover'];

  // whether a browser or screen act of the assistant runs, or ran a moment ago
  readonly isActing: Computer['isActing'];

  // the assistant's ask for a take-over, which a restart reopens
  readonly handover: Computer['handover'];

  // what the tools run on, which other features' tools run on too
  readonly toolOptions: ComputerToolOptions;
}

const refusedSchema = z.object({ code: z.string(), message: z.string() });

const takenOverMessage =
  'the user has taken over the computer; try again after it comes back to you';

export function buildComputerTools(options: ComputerToolOptions): ComputerTools {
  const state = buildComputerState();

  return {
    watch: options.computer.watch,
    startMove: options.computer.startMove,
    endMove: options.computer.endMove,
    takeover: options.computer.takeover,
    isActing: options.computer.isActing,
    handover: options.computer.handover,
    toolOptions: options,
    tools: [
      ...buildBrowserReadTools(options, state),
      ...buildBrowserLoadTools(options),
      ...buildBrowserActTools(options, state),
      ...buildScreenTools(options, state),
      ...buildShellTools(options, state),
      ...buildHandoverTools(options),
    ].map((tool) => withTakeoverGate(options, withMoveGate(options, tool))),
    connector: {
      reconcile: { kind: 'none' },
      run: (attempt) =>
        runPastHold(
          options.computer.takeover,
          async (): Promise<ProviderResponse> => {
            const moving = await refuseUntilMoved(options);
            const ran = await (moving ?? runQueued(options, state, attempt));

            // the refusal's code is read before the scrub, so a secret that equals a code can't
            // turn a retryable refusal into a final one
            const refused = refusedSchema.safeParse(ran.result['refused']);

            const result = await scrubQueuedResult(options, ran.result);

            const scrubbed = refusedSchema.safeParse(result['refused']);
            const message = scrubbed.success ? scrubbed.data.message : '';

            return refused.success
              ? toRefusal(refused.data.code, message)
              : {
                  kind: 'success',
                  result,
                  ...(ran.images === undefined || ran.images.length === 0
                    ? {}
                    : { images: ran.images }),
                };
          },
          { kind: 'refused_retryable', reason: takenOverMessage },
        ),
    },
  };
}

// While a person holds the desktop, the assistant reads it and changes nothing: these direct calls
// would move the screen under the person's hands.
const takenOverTools: ReadonlySet<string> = new Set([
  'computer.browser_open',
  'computer.browser_navigate',
  'computer.browser_reload',
  'computer.browser_close',
  'computer.browser_download',
  'computer.browser_scroll',
  'computer.screen_scroll',
  'computer.write_file',
  'computer.export_file',
]);

function withTakeoverGate(options: ComputerToolOptions, tool: ToolDefinition): ToolDefinition {
  if (!takenOverTools.has(tool.name)) {
    return tool;
  }

  return {
    ...tool,
    run: (call, context) =>
      runPastHold<ToolOutcome>(options.computer.takeover, () => tool.run(call, context), {
        status: 'ok',
        ...refuseComputer('TAKEN_OVER', takenOverMessage),
      }),
  };
}

// An attempt's start admits its call past the hold, so a call inside an admission runs, and the
// take-over waits for it. Any other call takes an admission of its own, so a take-over either
// refuses it or waits for it.
function runPastHold<Result>(
  takeover: Computer['takeover'],
  work: () => Promise<Result>,
  refusal: Result,
): Promise<Result> {
  if (takeover.isAdmitted()) {
    return work();
  }

  const admission = takeover.admit();

  if (admission === null) {
    return Promise.resolve(refusal);
  }

  return admission.run(work).finally(admission.release);
}

// Every tool answers COMPUTER_MOVING until the disks of an earlier release are copied, whatever
// else it would have checked first.
function withMoveGate(options: ComputerToolOptions, tool: ToolDefinition): ToolDefinition {
  const gated: ToolDefinition = {
    ...tool,
    run: async (call, context) => {
      const moving = await refuseUntilMoved(options);

      return moving === null ? tool.run(call, context) : { status: 'ok', ...moving };
    },
  };

  if (tool.prepare === undefined) {
    return gated;
  }

  const prepare = tool.prepare;

  return {
    ...gated,
    prepare: async (input, context) => {
      const moving = await refuseUntilMoved(options);

      return moving ?? refuseTypedSecret(options, tool.name, input) ?? prepare(input, context);
    },
  };
}

function refuseTypedSecret(
  options: ComputerToolOptions,
  tool: string,
  input: JSONObject,
): DirectResult | null {
  if (tool !== 'computer.browser_fill' && tool !== 'computer.screen_type') {
    return null;
  }

  const text = tool === 'computer.browser_fill' ? input['value'] : input['text'];

  if (typeof text !== 'string') {
    return null;
  }

  const found = options.findSecret(text);

  return found === null
    ? null
    : refuseComputer(
        'SECRET_REFUSED',
        `the text may hold a secret (rule ${found.rule}), so it was not typed`,
      );
}

// The queued tools under the names they had before the browser_ prefix. No tool carries them, but
// an action queued under one may still wait, and it settles as TAB_GONE.
export const legacyComputerToolNames = ['computer.fill', 'computer.click'] as const;

function runQueued(
  options: ComputerToolOptions,
  state: ComputerState,
  attempt: ComputerAttempt,
): Promise<DirectResult> {
  const refusal = refuseTypedSecret(options, attempt.tool, attempt.arguments);

  if (refusal !== null) {
    return Promise.resolve(refusal);
  }

  if (attempt.tool === 'computer.run') {
    return runShellCommand(options, state, { arguments: attempt.arguments });
  }

  if (attempt.tool === 'computer.screen_click' || attempt.tool === 'computer.screen_type') {
    return runScreenAct(options, state, attempt);
  }

  if (legacyComputerToolNames.some((name) => name === attempt.tool)) {
    return Promise.resolve(
      refuseComputer(
        'TAB_GONE',
        'the browser was replaced since the call was queued, so its tab is gone; open the page again',
      ),
    );
  }

  return runBrowserAct(options, state, attempt);
}

// A queued tool's result is written to the action's outcome before the recorder reads it, so the
// stored secrets are cut from it here, as the recorder cuts them from the copy that the model reads.
async function scrubQueuedResult(
  options: Pick<ComputerToolOptions, 'readGuard'>,
  result: JSONObject,
): Promise<JSONObject> {
  if (options.readGuard === undefined) {
    return result;
  }

  const scrub = await options.readGuard().readScrubber();

  return scrubJSONObject(result, scrub);
}

function toRefusal(code: string, message: string): ProviderResponse {
  return code === 'BUSY' || code === 'COMPUTER_MOVING'
    ? { kind: 'refused_retryable', reason: message }
    : { kind: 'refused', reason: message };
}

export const computerToolNames = [
  'computer.browser_open',
  'computer.browser_navigate',
  'computer.browser_reload',
  'computer.browser_read',
  'computer.browser_screenshot',
  'computer.browser_scroll',
  'computer.browser_close',
  'computer.browser_download',
  'computer.browser_fill',
  'computer.browser_click',
  'computer.screenshot',
  'computer.screen_scroll',
  'computer.screen_click',
  'computer.screen_type',
  'computer.run',
  'computer.read_file',
  'computer.write_file',
  'computer.export_file',
  'computer.handover',
  'computer.handover_cancel',
  'computer.take_back',
] as const;
