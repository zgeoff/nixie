import type { FakeDesktop } from '@heynixie/computer/test-utils';
import { STORY_MARK, STORY_SIGN_UP } from './constants.ts';

type Ask = Parameters<FakeDesktop['reply']>[0];

type Reply = Awaited<ReturnType<FakeDesktop['reply']>>;

// A sign-up page that takes the password and then stays where it is, and that gives a copy of
// itself. The desktop answers everything else.
export async function answerStoryFill(
  desktop: Pick<FakeDesktop, 'question'>,
  ask: Ask,
): Promise<Reply> {
  if (ask.kind === 'type-secrets') {
    const origin = new URL(STORY_SIGN_UP).origin;

    await desktop.question({
      kind: 'open-fill',
      ask: 1,
      origin,
      controls: ask.fields.map((control) => ({ control, origin, depth: 0 })),
    });

    return { kind: 'typed-secrets', hasFilled: true, stoppedAt: null, text: STORY_MARK };
  }

  if (ask.kind === 'read-landing') {
    return {
      kind: 'landing',
      origin: new URL(STORY_SIGN_UP).origin,
      address: STORY_SIGN_UP,
      hasMoved: false,
      hasPasswordField: true,
      hasCardField: false,
      bankCheck: 'none',
    };
  }

  if (ask.kind === 'save-page') {
    const copy = new TextEncoder().encode(`<p>${STORY_MARK}</p>`);

    return { kind: 'file', base64: copy.toBase64() };
  }

  return null;
}
