import type { ToolDeclaration } from '../../libs/wire/src/entries/loop/index.ts';
import { buildToolSearchTool } from '../../modules/tools/src/search/build-tool-search-tool.ts';
import { toolSearchName } from '../../modules/tools/src/search/constants.ts';
import { renderDeferredToolBlock } from '../../modules/tools/src/search/render-deferred-tool-block.ts';
import { toSDKToolName } from '../../modules/tools/src/tool-name/to-sdk-tool-name.ts';

// The opening of one transcript: its system prompt, its tool list, which of those tools are
// deferred, and the first user message, which ends with the block of deferred names.
export interface Opening {
  readonly system: string;
  readonly tools: readonly ToolDeclaration[];
  readonly deferred: readonly string[];
  readonly userText: string;
}

// The search tool's name and description, and the block of deferred names, come from the product,
// so the spike measures the wording the loop harness sends.
export const searchToolName = toSDKToolName(toolSearchName);
export const loadedToolName = 'mcp__nixie__tide_read';

// About 2,600 tokens, past the smallest cacheable prefix of each model the spike calls: 512 on
// claude-haiku-5-5 and 1,024 on the Responses API.
const filler = 'The harbour master logs each vessel that enters and leaves the harbour, with its berth and the tide. '.repeat(130);

// The nonce sits in the system prompt and in a tool description, so 2 sequences never share a
// cached prefix, not even the tool list's breakpoint. Each nonce has the same length, so both
// sequences send the same number of tokens.
export function buildOpening(nonce: string): Opening {
  const tools: ToolDeclaration[] = [
    {
      name: 'mcp__nixie__mail_send',
      description: 'Sends an email to one person on the allowed list, and returns the message ID.',
      inputSchema: {
        type: 'object',
        properties: {
          to: { type: 'string', description: 'The address to send to.' },
          subject: { type: 'string', description: 'The subject line.' },
          body: { type: 'string', description: 'The plain text body.' },
        },
        required: ['to', 'subject', 'body'],
      },
    },
    {
      name: 'mcp__nixie__calendar_add',
      description: 'Adds an event to the calendar, and returns its short ID.',
      inputSchema: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'The event title.' },
          startsAt: { type: 'string', description: 'The start time, as an ISO 8601 date and time.' },
        },
        required: ['title', 'startsAt'],
      },
    },
    {
      name: loadedToolName,
      description: 'Reads the tide table for a harbour pier, and returns the time of the next high tide.',
      inputSchema: {
        type: 'object',
        properties: { pier: { type: 'string', description: 'The name of the pier.' } },
        required: ['pier'],
      },
    },
    {
      name: 'mcp__nixie__note_read',
      description: `Opens a note you saved earlier in your notebook, by the short ID you gave it. Notebook ${nonce}.`,
      inputSchema: {
        type: 'object',
        properties: { id: { type: 'string', description: 'The note short ID, such as N4.' } },
        required: ['id'],
      },
    },
    {
      name: searchToolName,
      description: buildToolSearchTool().description,
      inputSchema: {
        type: 'object',
        properties: { query: { type: 'string', description: 'What the tool must do, in a few words.' } },
        required: ['query'],
      },
    },
  ];
  const deferred = ['mcp__nixie__mail_send', 'mcp__nixie__calendar_add', loadedToolName];

  return {
    system: `You are a harbour assistant. Reference ${nonce}.\n\n${filler}`,
    tools,
    deferred,
    userText: ['When is the next high tide at Dunmore pier? Use a tool to find out.', '', renderDeferredToolBlock(deferred) ?? ''].join('\n'),
  };
}
