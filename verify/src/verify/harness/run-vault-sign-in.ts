import type { ContractClient } from '@heynixie/contract';
import type { ScriptedReply } from '@heynixie/testing';
import { z } from 'zod';
import { isConversationTurn } from './build-scripted-replies';
import type { ReplyQueue } from './run-device-show';

interface VaultEntryArgs {
  readonly label: string;
  readonly origin: string;
  readonly username: string;
  readonly password: string;
}

type RequestEntry = (operation: 'addVaultEntry', args: VaultEntryArgs) => Promise<unknown>;

interface VaultSignInSession {
  readonly siteURL: string;
  readonly text: string;
}

// the entry's sign-in, which the harness page accepts, and the control of its form on the page
export const vaultSignIn = {
  label: 'library card',
  username: 'nix@example.net',
  password: 'fern-and-moss-12',

  // the submit button of the harness page's form, which the snapshot numbers third
  submit: 'E3',
} as const;

// Adds an entry for the harness page to the vault, which the vault page adds only after a passkey
// tap, then queues the turn that opens the page's sign-in form and signs in to the entry, and sends
// the owner's message. Returns the entry's short ID and how many replies it queued.
export async function runVaultSignIn(
  client: ContractClient,
  model: ReplyQueue,
  request: RequestEntry,
  session: VaultSignInSession,
): Promise<{ account: string; replies: number }> {
  const origin = new URL(session.siteURL).origin;

  const added = await request('addVaultEntry', {
    label: vaultSignIn.label,
    origin,
    username: vaultSignIn.username,
    password: vaultSignIn.password,
  });

  const account = z.string().min(1).parse(added);

  const calls: ScriptedReply[] = [
    {
      toolUse: {
        name: 'mcp__nixie__computer_browser_open',
        input: { url: `${session.siteURL}login` },
      },
    },
    {
      toolUse: {
        name: 'mcp__nixie__account_sign_in',
        input: { tab: 't1', account, submit: vaultSignIn.submit },
      },
    },
    { text: session.text },
  ];

  const replies = calls.map((reply) => Object.assign(reply, { when: isConversationTurn }));

  model.addReplies(...replies);

  await client.conversation.send({
    clientMessageId: crypto.randomUUID(),
    images: [],
    spans: [],
    text: 'Sign in to the library card in your browser.',
    thread: 'conversation',
  });

  return { account, replies: replies.length };
}
