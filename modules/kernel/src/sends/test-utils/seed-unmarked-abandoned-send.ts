import type { KernelContext } from '../../kernel-parts.ts';

// A send given up on before its outcome event could say that the send may have gone, which the
// kernel now says for every send whose attempt was not plainly refused.
export async function seedUnmarkedAbandonedSend(
  context: Pick<KernelContext, 'write'>,
  sendID: string,
): Promise<void> {
  await context.write((ktx) =>
    ktx.append({
      kind: 'kernel.send-outcome',
      subject: { type: 'kernel.send', id: sendID },
      clear: { kind: 'abandoned', by: 'owner', confirmedBy: null },
    }),
  );
}
