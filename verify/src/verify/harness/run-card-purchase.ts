import type { ContractClient } from '@heynixie/contract';
import type { ScriptedReply } from '@heynixie/testing';
import { z } from 'zod';
import { isConversationTurn } from './build-scripted-replies';
import type { ReplyQueue } from './run-device-show';

interface CardArgs {
  readonly label: string;
  readonly number: string;
  readonly expiry: string;
  readonly code: string;
}

type RequestCard = (operation: 'addVaultCard', args: CardArgs) => Promise<unknown>;

interface CardPurchaseSession {
  readonly siteURL: string;
  readonly text: string;
}

// the stand-in card that the harness checkout takes, and the controls of its page
const cardPurchase = {
  label: 'club card',
  number: '4929111122223333',
  expiry: '12/31',
  code: '58173',

  // the pay button of the harness checkout; a snapshot numbers only the page's own controls, never
  // those inside the card frame, so the button is the first
  submit: 'E1',
} as const;

// Adds the stand-in card to the vault, which the vault page adds only after a passkey tap, then
// queues the turn that opens the harness checkout and pays for it, and sends the owner's message.
// Returns the card's short ID and how many replies it queued.
export async function runCardPurchase(
  client: ContractClient,
  model: ReplyQueue,
  request: RequestCard,
  session: CardPurchaseSession,
): Promise<{ card: string; replies: number }> {
  const added = await request('addVaultCard', {
    label: cardPurchase.label,
    number: cardPurchase.number,
    expiry: cardPurchase.expiry,
    code: cardPurchase.code,
  });

  const card = z.string().min(1).parse(added);

  const calls: ScriptedReply[] = [
    {
      toolUse: {
        name: 'mcp__nixie__computer_browser_open',
        input: { url: `${session.siteURL}checkout` },
      },
    },
    {
      toolUse: {
        name: 'mcp__nixie__wallet_pay',
        input: {
          tab: 't1',
          card,
          amount: { value: '8.00', currency: 'USD' },
          item: 'one font licence',
          submit: cardPurchase.submit,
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
    text: 'Buy the font licence with the club card.',
    thread: 'conversation',
  });

  return { card, replies: replies.length };
}
