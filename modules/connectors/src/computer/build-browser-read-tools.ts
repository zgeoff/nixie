import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { browserPageFields } from './browser-page-fields';
import { buildIdleNote } from './build-idle-note';
import { computerInputSchema } from './computer-input-schema';
import type { ComputerState } from './computer-state';
import type { ComputerToolOptions } from './computer-tool-options';
import { filledTabNotes } from './filled-tab-notes';
import { buildChallengeField } from './handover/build-challenge-field';
import { hostOf } from './host-of';
import { prepareTabRead } from './prepare-tab-read';
import { readWebAddress } from './read-web-address';
import { refuseBlockedCapture } from './refuse-blocked-capture';
import { refuseTabGone } from './refuse-tab-gone';
import { refuseWrongReply } from './refuse-wrong-reply';
import { runComputerCall } from './run-computer-call';
import { showPicture } from './show-picture';
import { writeComputerPage } from './write-computer-page';

// The browser tools that run directly: open, read, screenshot, scroll, close and download.
export function buildBrowserReadTools(
  options: ComputerToolOptions,
  state: ComputerState,
): readonly ToolDefinition[] {
  return [
    buildOpenTool(options),
    buildReadTool(options),
    buildScreenshotTool(options),
    buildScrollTool(options),
    buildCloseTool(options),
    buildDownloadTool(options, state),
  ];
}

const diskNote = [
  ' The browser keeps its sign-ins on a disk of its own, which survives a restart. isDiskNew ',
  'true means the disk started empty, so whatever it held before, such as a sign-in, is gone.',
].join('');

const openArguments = z.object({ url: z.string().min(1) });
const openTimeoutMs = 60_000;

function buildOpenTool(options: ComputerToolOptions): ToolDefinition {
  return {
    name: 'computer.browser_open',
    description: [
      'Opens a web page in a new tab of your own browser, and returns the tab ID and the ',
      "page's text. The browser runs scripts and keeps its sign-ins, so use it for a site ",
      'that needs you signed in, or a page web.fetch cannot read. For any other page, use ',
      'web.fetch, which costs less. A tab stays open until you close it, and with 5 open, a ',
      'new one is refused with TAB_LIMIT, so close one with computer.browser_close first. ',
      'When the page shows a CAPTCHA, challenge says so, and computer.handover asks ',
      '{{ owner.name }} to solve it.',
      diskNote,
      browserPageFields.pageNote,
      browserPageFields.blockedNote,
      buildIdleNote(options.computer.idleMs),
    ].join(''),
    input: {
      type: 'object',
      properties: {
        url: {
          type: 'string',
          minLength: 1,
          description: 'The http or https URL of the page, such as https://example.org/account.',
        },
      },
      required: ['url'],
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
      const target = readWebAddress(openArguments.parse(input).url);
      const prepared = typeof target === 'string' ? { destinations: [hostOf(target)] } : target;

      return Promise.resolve(prepared);
    },
    run: async (call, context) => {
      const target = readWebAddress(openArguments.parse(call.input).url);

      if (typeof target !== 'string') {
        return { status: 'ok', ...target };
      }

      const outcome = await runComputerCall(options, {
        run: context.run,
        namedURL: target,
        timeoutMs: openTimeoutMs,
        request: {
          op: 'open',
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

      const tab = options.computer.tabs.add(outcome.reply.tab);

      return {
        status: 'ok',
        ...(await writeComputerPage(options, context.run, tab, outcome.reply)),
      };
    },
  };
}

const readArguments = z.object({ tab: z.string().min(1), mode: z.enum(['text', 'snapshot']) });
const readTimeoutMs = 30_000;

function buildReadTool(options: ComputerToolOptions): ToolDefinition {
  return {
    name: 'computer.browser_read',
    description: [
      'Reads what an open tab shows now, and returns its text. Use it after a page changed ',
      'by itself, or when you need control IDs that an earlier read did not give. To load the ',
      'page again from the site, use computer.browser_reload.',
      browserPageFields.pageNote,
      buildIdleNote(options.computer.idleMs),
    ].join(''),
    input: {
      type: 'object',
      properties: {
        tab: computerInputSchema.tab,
        mode: {
          type: 'string',
          enum: ['text', 'snapshot'],
          description:
            'text gives the readable text, which costs less. snapshot also marks each ' +
            'control, such as [E4 textbox "Name"], so you can fill or click it.',
        },
      },
      required: ['tab', 'mode'],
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
    prepare: (input, context) => prepareTabRead(options, context, readArguments.parse(input).tab),
    run: async (call, context) => {
      const input = readArguments.parse(call.input);
      const guestTab = options.computer.tabs.find(input.tab);

      if (guestTab === null) {
        return { status: 'ok', ...refuseTabGone(options, input.tab) };
      }

      const outcome = await runComputerCall(options, {
        run: context.run,
        namedURL: null,
        timeoutMs: readTimeoutMs,
        request: { op: 'read', tab: guestTab, mode: input.mode },
      });

      if (outcome.kind === 'refused' || outcome.reply.kind !== 'page') {
        return {
          status: 'ok',
          ...(outcome.kind === 'refused' ? outcome.result : refuseWrongReply()),
        };
      }

      const blocked = await refuseBlockedCapture(
        options,
        context.callSequence,
        outcome.reply.page.url,
      );

      if (blocked !== null) {
        return { status: 'ok', ...blocked };
      }

      return {
        status: 'ok',
        ...(await writeComputerPage(options, context.run, input.tab, outcome.reply)),
      };
    },
  };
}

const screenshotArguments = z.object({
  tab: z.string().min(1),
  control: z.string().min(1).optional(),
});

const pictureResults = {
  tab: 'owner_data',
  url: 'untrusted',
  width: 'untrusted',
  height: 'untrusted',
  isShown: 'owner_data',
  challenge: 'owner_data',
  refused: 'untrusted',
} as const;

function buildScreenshotTool(options: ComputerToolOptions): ToolDefinition {
  return {
    name: 'computer.browser_screenshot',
    description: [
      'Shows you a picture of what an open tab shows, or of one control on it. Use it when ',
      'the look of the page matters, such as a chart or a layout, because page text from ',
      'computer.browser_read costs far fewer tokens. isShown false means this session had no ',
      'room for the picture. A control that moved or lies outside the view is refused with ',
      'STALE_ELEMENT, so scroll to it or read the page again.',
      filledTabNotes.tab,
      buildIdleNote(options.computer.idleMs),
    ].join(''),
    input: {
      type: 'object',
      properties: {
        tab: computerInputSchema.tab,
        control: {
          ...computerInputSchema.element,
          description:
            'The ID of one control to picture, such as E4. It never scrolls the page. Leave ' +
            'it out to picture the visible part of the page.',
        },
      },
      required: ['tab'],
      additionalProperties: false,
    },
    output: {
      type: 'object',
      properties: {
        tab: { type: 'string' },
        url: { type: 'string' },
        width: { type: 'number' },
        height: { type: 'number' },
        isShown: { type: 'boolean' },
        challenge: { type: 'string' },
        refused: { type: 'object' },
      },
      additionalProperties: false,
    },
    declaration: {
      effects: ['fetch'],
      destinations: [],
      amount: null,
      content: [],
      results: pictureResults,
    },
    execution: 'direct',
    prepare: (input, context) =>
      prepareTabRead(options, context, screenshotArguments.parse(input).tab),
    run: async (call, context) => {
      const input = screenshotArguments.parse(call.input);
      const guestTab = options.computer.tabs.find(input.tab);

      if (guestTab === null) {
        return { status: 'ok', ...refuseTabGone(options, input.tab) };
      }

      const outcome = await runComputerCall(options, {
        run: context.run,
        namedURL: null,
        timeoutMs: readTimeoutMs,
        request: {
          op: 'screenshot',
          tab: guestTab,
          ...(input.control === undefined ? {} : { control: input.control }),
        },
      });

      if (outcome.kind === 'refused' || outcome.reply.kind !== 'screenshot') {
        return {
          status: 'ok',
          ...(outcome.kind === 'refused' ? outcome.result : refuseWrongReply()),
        };
      }

      const blocked = await refuseBlockedCapture(options, context.callSequence, outcome.reply.url);

      if (blocked !== null) {
        return { status: 'ok', ...blocked };
      }

      return showPicture(options, context.run, {
        base64: outcome.reply.base64,
        result: {
          tab: input.tab,
          url: outcome.reply.url,
          width: outcome.reply.width,
          height: outcome.reply.height,
          ...buildChallengeField(outcome.reply.hasChallenge),
        },
      });
    },
  };
}

const scrollArguments = z.object({ tab: z.string().min(1), to: z.string().min(1) });

function buildScrollTool(options: ComputerToolOptions): ToolDefinition {
  return {
    name: 'computer.browser_scroll',
    description: [
      'Scrolls an open tab, and shows you a picture of what it shows after. Use it to bring a ',
      'part of the page into view before a screenshot or a screen click. It returns no page ',
      'text, so read the page with computer.browser_read. isAtEnd is true when the page ',
      'cannot scroll further that way: the top for up, and the bottom otherwise.',
      filledTabNotes.tab,
      buildIdleNote(options.computer.idleMs),
    ].join(''),
    input: {
      type: 'object',
      properties: {
        tab: computerInputSchema.tab,
        to: {
          type: 'string',
          minLength: 1,
          description:
            'up or down, to scroll most of a screen that way, or the ID of a control, such ' +
            'as E4, to scroll it into view.',
        },
      },
      required: ['tab', 'to'],
      additionalProperties: false,
    },
    output: {
      type: 'object',
      properties: {
        tab: { type: 'string' },
        isAtEnd: { type: 'boolean' },
        isShown: { type: 'boolean' },
        refused: { type: 'object' },
      },
      additionalProperties: false,
    },
    declaration: {
      effects: ['fetch'],
      destinations: [],
      amount: null,
      content: [],
      results: {
        tab: 'owner_data',
        isAtEnd: 'untrusted',
        isShown: 'owner_data',
        refused: 'untrusted',
      },
    },
    execution: 'direct',
    prepare: (input, context) => prepareTabRead(options, context, scrollArguments.parse(input).tab),
    run: async (call, context) => {
      const input = scrollArguments.parse(call.input);
      const guestTab = options.computer.tabs.find(input.tab);

      if (guestTab === null) {
        return { status: 'ok', ...refuseTabGone(options, input.tab) };
      }

      const outcome = await runComputerCall(options, {
        run: context.run,
        namedURL: null,
        timeoutMs: readTimeoutMs,
        request: { op: 'scroll', tab: guestTab, to: input.to },
      });

      if (outcome.kind === 'refused' || outcome.reply.kind !== 'scroll') {
        return {
          status: 'ok',
          ...(outcome.kind === 'refused' ? outcome.result : refuseWrongReply()),
        };
      }

      const blocked = await refuseBlockedCapture(options, context.callSequence, outcome.reply.url);

      if (blocked !== null) {
        return { status: 'ok', ...blocked };
      }

      return showPicture(options, context.run, {
        base64: outcome.reply.base64,
        result: { tab: input.tab, isAtEnd: outcome.reply.isAtEnd },
      });
    },
  };
}

const tabArguments = z.object({ tab: z.string().min(1) });

function buildCloseTool(options: ComputerToolOptions): ToolDefinition {
  return {
    name: 'computer.browser_close',
    description: [
      'Closes an open tab of your browser, and returns its tab ID. Use it when you are done ',
      'with a page, because the browser holds at most 5 tabs.',
      buildIdleNote(options.computer.idleMs),
    ].join(''),
    input: {
      type: 'object',
      properties: { tab: computerInputSchema.tab },
      required: ['tab'],
      additionalProperties: false,
    },
    output: {
      type: 'object',
      properties: { closed: { type: 'string' }, refused: { type: 'object' } },
      additionalProperties: false,
    },
    declaration: {
      effects: ['note'],
      destinations: [],
      amount: null,
      content: [],
      results: { closed: 'owner_data', refused: 'untrusted' },
    },
    execution: 'direct',
    run: async (call, context) => {
      const input = tabArguments.parse(call.input);
      const guestTab = options.computer.tabs.find(input.tab);

      if (guestTab === null) {
        return { status: 'ok', ...refuseTabGone(options, input.tab) };
      }

      const outcome = await runComputerCall(options, {
        run: context.run,
        namedURL: null,
        timeoutMs: readTimeoutMs,
        request: { op: 'close', tab: guestTab },
      });

      options.computer.tabs.remove(input.tab);

      return {
        status: 'ok',
        ...(outcome.kind === 'refused' ? outcome.result : { result: { closed: input.tab } }),
      };
    },
  };
}

const elementArguments = z.object({ tab: z.string().min(1), element: z.string().min(1) });

function buildDownloadTool(options: ComputerToolOptions, state: ComputerState): ToolDefinition {
  return {
    name: 'computer.browser_download',
    description: [
      'Clicks a download link or button of an open tab, saves the file to your shell at ',
      '~/files/downloads/, and returns its path. Use it in place of computer.browser_click ',
      'for a link that downloads a file. Then read the file with computer.read_file, run a ',
      'command on it, or hand it to {{ owner.name }} with computer.export_file. A file of ',
      'the same name is replaced, a file past 25 MiB is refused, and the download stops a ',
      'computer.run that waits for review.',
      filledTabNotes.tab,
      buildIdleNote(options.computer.idleMs),
    ].join(''),
    input: {
      type: 'object',
      properties: {
        tab: computerInputSchema.tab,
        element: {
          ...computerInputSchema.element,
          description: 'The ID of the download link or button, such as E4.',
        },
      },
      required: ['tab', 'element'],
      additionalProperties: false,
    },
    output: {
      type: 'object',
      properties: {
        path: { type: 'string' },
        bytes: { type: 'number' },
        isDiskNew: { type: 'boolean' },
        refused: { type: 'object' },
      },
      additionalProperties: false,
    },
    declaration: {
      effects: ['fetch'],
      destinations: [],
      amount: null,
      content: [],
      results: {
        path: 'untrusted',
        bytes: 'owner_data',
        isDiskNew: 'owner_data',
        refused: 'untrusted',
      },
    },
    execution: 'direct',
    run: async (call, context) => {
      const input = elementArguments.parse(call.input);
      const guestTab = options.computer.tabs.find(input.tab);

      if (guestTab === null) {
        return { status: 'ok', ...refuseTabGone(options, input.tab) };
      }

      const outcome = await runComputerCall(options, {
        run: context.run,
        namedURL: null,
        timeoutMs: 60_000,
        request: { op: 'download', tab: guestTab, element: input.element },
      });

      if (outcome.kind === 'refused' || outcome.reply.kind !== 'file') {
        return {
          status: 'ok',
          ...(outcome.kind === 'refused' ? outcome.result : refuseWrongReply()),
        };
      }

      const name = outcome.reply.name.replaceAll(/[^\w.-]/gu, '_');
      const path = `downloads/${name}`;

      const written = await runComputerCall(options, {
        run: context.run,
        namedURL: null,
        timeoutMs: readTimeoutMs,
        request: { op: 'writeFile', path, base64: outcome.reply.base64 },
      });

      state.files.count += 1;

      if (written.kind === 'refused' || written.reply.kind !== 'written') {
        return {
          status: 'ok',
          ...(written.kind === 'refused' ? written.result : refuseWrongReply()),
        };
      }

      return {
        status: 'ok',
        result: { path, bytes: written.reply.bytes, isDiskNew: written.reply.isDiskNew },
      };
    },
  };
}
