import type { FakeDesktop } from '@heynixie/computer/test-utils';
import { STORY_CHECKOUT, STORY_MARK } from './constants.ts';

type Ask = Parameters<FakeDesktop['reply']>[0];

type Reply = Awaited<ReturnType<FakeDesktop['reply']>>;

// A page that takes what is typed and then stays where it is, and that gives a copy of itself. Only the
// checkout moves on to a page that thanks the buyer. The desktop answers everything else.
export async function answerStoryFill(
  desktop: Pick<FakeDesktop, 'question' | 'readPage'>,
  ask: Ask,
): Promise<Reply> {
  if (ask.kind === 'type-secrets') {
    const origin = new URL(desktop.readPage(ask.tab).address).origin;

    await desktop.question({
      kind: 'open-fill',
      ask: 1,
      origin,
      controls: ask.fields.map((control) => ({ control, origin, depth: 0 })),
    });

    return { kind: 'typed-secrets', hasFilled: true, stoppedAt: null, text: STORY_MARK };
  }

  if (ask.kind === 'read-landing') {
    const address = desktop.readPage(ask.tab).address;
    const isPaid = address === STORY_CHECKOUT;

    return {
      kind: 'landing',
      origin: new URL(address).origin,
      address,
      hasMoved: isPaid,
      hasPasswordField: !isPaid,
      hasCardField: !isPaid,
      bankCheck: 'none',
    };
  }

  if (ask.kind === 'save-page') {
    const copy = new TextEncoder().encode(`<p>${STORY_MARK}</p>`);

    return { kind: 'file', base64: copy.toBase64() };
  }

  return null;
}
