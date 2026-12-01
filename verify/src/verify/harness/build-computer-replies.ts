import type { ScriptedReply } from '@heynixie/testing';
import { match } from 'ts-pattern';
import { isConversationTurn } from './build-scripted-replies';

export interface ComputerSessionInput {
  readonly kind:
    | 'browser'
    | 'browser-navigate'
    | 'browser-two-tabs'
    | 'fetch-and-open'
    | 'shell'
    | 'shell-processes'
    | 'screen';
  readonly text: string;
}

// A journey needs a fixed turn for each kind, because the CLI cannot make the model choose. Each
// reply answers only the conversation's turn: the consent checker asks the same model about a call
// that waits for approval, and would take the turn's next reply.
export function buildComputerReplies(
  input: ComputerSessionInput,
  siteURL: string,
): ScriptedReply[] {
  return buildKindReplies(input, siteURL).map((reply) =>
    Object.assign(reply, { when: isConversationTurn }),
  );
}

function buildKindReplies(input: ComputerSessionInput, siteURL: string): ScriptedReply[] {
  return match(input.kind)
    .with('browser', (): ScriptedReply[] => [
      { toolUse: { name: 'mcp__nixie__computer_browser_open', input: { url: siteURL } } },
      { text: input.text },
    ])
    .with('browser-two-tabs', (): ScriptedReply[] => [
      { toolUse: { name: 'mcp__nixie__computer_browser_open', input: { url: siteURL } } },
      { toolUse: { name: 'mcp__nixie__computer_browser_open', input: { url: `${siteURL}next` } } },
      { text: input.text },
    ])
    .with('fetch-and-open', (): ScriptedReply[] => [
      { toolUse: { name: 'mcp__nixie__web_fetch', input: { url: siteURL } } },
      { toolUse: { name: 'mcp__nixie__computer_browser_open', input: { url: siteURL } } },
      { text: input.text },
    ])
    .with('browser-navigate', (): ScriptedReply[] => [
      {
        toolUse: {
          name: 'mcp__nixie__computer_browser_navigate',
          input: { tab: 't1', url: `${siteURL}next` },
        },
      },
      { toolUse: { name: 'mcp__nixie__computer_browser_reload', input: { tab: 't1' } } },
      { text: input.text },
    ])
    .with('shell-processes', (): ScriptedReply[] => [
      { toolUse: { name: 'mcp__nixie__computer_run', input: { command: 'ps -e -o args=' } } },
      { text: input.text },
    ])
    .with('screen', (): ScriptedReply[] => [
      { toolUse: { name: 'mcp__nixie__computer_screenshot', input: {} } },
      {
        toolUse: {
          name: 'mcp__nixie__computer_screen_click',
          input: { x: 640, y: 400, button: 'left' },
        },
      },
      { text: input.text },
    ])
    .with('shell', (): ScriptedReply[] => [
      {
        toolUse: {
          name: 'mcp__nixie__computer_write_file',
          input: { path: 'notes/hello.txt', text: 'hello from the shell' },
        },
      },
      { toolUse: { name: 'mcp__nixie__computer_read_file', input: { path: 'notes/hello.txt' } } },
      { text: input.text },
    ])
    .exhaustive();
}
