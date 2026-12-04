import type { ContractClient } from '@heynixie/contract';
import type { ScriptedReply } from '@heynixie/testing';
import { isConversationTurn } from './build-scripted-replies';
import type { ReplyQueue } from './run-device-show';

interface VaultSignUpSession {
  readonly siteURL: string;
  readonly text: string;
}

// the sign-up the harness page takes, and the control of its form on the page
export const vaultSignUp = {
  label: 'garden forum',
  username: 'nix@example.net',

  // the submit button of the harness page's sign-up form, which the snapshot numbers fourth
  submit: 'E4',
} as const;

// Queues the turn that opens the harness page's sign-up form and signs the assistant up for an
// account on it, then sends the user's message. Returns how many replies it queued.
export async function runVaultSignUp(
  client: ContractClient,
  model: ReplyQueue,
  session: VaultSignUpSession,
): Promise<{ replies: number }> {
  const calls: ScriptedReply[] = [
    {
      toolUse: {
        name: 'mcp__nixie__computer_browser_open',
        input: { url: `${session.siteURL}join` },
      },
    },
    {
      toolUse: {
        name: 'mcp__nixie__account_sign_up',
        input: {
          tab: 't1',
          label: vaultSignUp.label,
          username: vaultSignUp.username,
          submit: vaultSignUp.submit,
        },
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
    text: 'Sign up for the garden forum in your browser.',
    thread: 'conversation',
  });

  return { replies: replies.length };
}
