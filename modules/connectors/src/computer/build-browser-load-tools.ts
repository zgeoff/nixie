import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { browserPageFields } from './browser-page-fields';
import { buildIdleNote } from './build-idle-note';
import { computerInputSchema } from './computer-input-schema';
import type { ComputerToolOptions } from './computer-tool-options';
import { hostOf } from './host-of';
import { prepareTabRead } from './prepare-tab-read';
import { readWebAddress } from './read-web-address';
import { refuseTabGone } from './refuse-tab-gone';
import { refuseWrongReply } from './refuse-wrong-reply';
import { runComputerCall } from './run-computer-call';
import { writeComputerPage } from './write-computer-page';

export function buildBrowserLoadTools(options: ComputerToolOptions): readonly ToolDefinition[] {
  return [buildNavigateTool(options), buildReloadTool(options)];
}

const loadTimeoutMs = 60_000;
const navigateArguments = z.object({ tab: z.string().min(1), url: z.string().min(1) });

function buildNavigateTool(options: ComputerToolOptions): ToolDefinition {
  return {
    name: 'computer.browser_navigate',
    description: [
      'Loads a new page in a tab that is already open, and returns its text. Use it in place ',
      'of computer.browser_open when you are done with the page in a tab, because the tab ',
      'keeps its ID and takes no new place among the 5 tabs. The new page is checked against ',
      'the rules for its site, as computer.browser_open checks it.',
      browserPageFields.pageNote,
      browserPageFields.blockedNote,
      buildIdleNote(options.computer.idleMs),
    ].join(''),
    input: {
      type: 'object',
      properties: {
        tab: computerInputSchema.tab,
        url: {
          type: 'string',
          minLength: 1,
          description: 'The http or https URL of the page, such as https://example.org/orders.',
        },
      },
      required: ['tab', 'url'],
      additionalProperties: false,
    },
    output: browserPageFields.pageOutput,
    declaration: {
      effects: ['fetch'],
      destinations: [],
      amount: null,
      content: [],
      results: browserPageFields.pageResults,
    },
    execution: 'direct',
    prepare: (input) => {
      const named = navigateArguments.parse(input);

      if (options.computer.tabs.find(named.tab) === null) {
        return Promise.resolve(refuseTabGone(options, named.tab));
      }

      const target = readWebAddress(named.url);
      const prepared = typeof target === 'string' ? { destinations: [hostOf(target)] } : target;

      return Promise.resolve(prepared);
    },
    run: async (call, context) => {
      const input = navigateArguments.parse(call.input);
      const target = readWebAddress(input.url);

      if (typeof target !== 'string') {
        return { status: 'ok', ...target };
      }

      const guestTab = options.computer.tabs.find(input.tab);

      if (guestTab === null) {
        return { status: 'ok', ...refuseTabGone(options, input.tab) };
      }

      const outcome = await runComputerCall(options, {
        run: context.run,
        namedURL: target,
        timeoutMs: loadTimeoutMs,
        request: {
          op: 'navigate',
          tab: guestTab,
          url: target,
          limits: options.fetch.limits,
          deniedRanges: [...options.deniedRanges],
        },
      });

      if (outcome.kind === 'refused' || outcome.reply.kind !== 'page') {
        return {
          status: 'ok',
          ...(outcome.kind === 'refused' ? outcome.result : refuseWrongReply()),
        };
      }

      return {
        status: 'ok',
        ...(await writeComputerPage(options, context.run, input.tab, outcome.reply)),
      };
    },
  };
}

const reloadArguments = z.object({ tab: z.string().min(1) });

function buildReloadTool(options: ComputerToolOptions): ToolDefinition {
  return {
    name: 'computer.browser_reload',
    description: [
      'Loads the page an open tab shows again from its site, and returns its text. Use it ',
      'when the page may have changed on the site, such as an order status. To read the tab ',
      'without loading it again, use computer.browser_read.',
      browserPageFields.pageNote,
      browserPageFields.blockedNote,
      buildIdleNote(options.computer.idleMs),
    ].join(''),
    input: {
      type: 'object',
      properties: { tab: computerInputSchema.tab },
      required: ['tab'],
      additionalProperties: false,
    },
    output: browserPageFields.pageOutput,
    declaration: {
      effects: ['fetch'],
      destinations: [],
      amount: null,
      content: [],
      results: browserPageFields.pageResults,
    },
    execution: 'direct',
    prepare: (input, context) => prepareTabRead(options, context, reloadArguments.parse(input).tab),
    run: async (call, context) => {
      const input = reloadArguments.parse(call.input);
      const guestTab = options.computer.tabs.find(input.tab);

      if (guestTab === null) {
        return { status: 'ok', ...refuseTabGone(options, input.tab) };
      }

      const outcome = await runComputerCall(options, {
        run: context.run,
        namedURL: null,
        timeoutMs: loadTimeoutMs,
        request: { op: 'reload', tab: guestTab, limits: options.fetch.limits },
      });

      if (outcome.kind === 'refused' || outcome.reply.kind !== 'page') {
        return {
          status: 'ok',
          ...(outcome.kind === 'refused' ? outcome.result : refuseWrongReply()),
        };
      }

      return {
        status: 'ok',
        ...(await writeComputerPage(options, context.run, input.tab, outcome.reply)),
      };
    },
  };
}
