import type { ForgetDescription, ReadAct, SubjectRef } from '../../system/modules/types.ts';

// The memories that cite what you forget, which stay.
export async function describeMemoryCitations(
  subject: SubjectRef,
  read: ReadAct,
): Promise<ForgetDescription<'memory'> | null> {
  const citing = await read('memory.list-citing', { subject });

  if (citing.count === 0) {
    return null;
  }

  const items = citing.items.map((item) => item.gist);
  const more = citing.count - items.length;

  const sentence =
    citing.count === 1
      ? '1 memory cites it, and stays:'
      : `${String(citing.count)} memories cite it, and stay:`;

  return {
    lines: [{ sentence, items: more > 0 ? [...items, `and ${String(more)} more`] : items }],
  };
}
