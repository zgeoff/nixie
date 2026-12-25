import type { AttemptContext } from '@heynixie/kernel';
import { toSentAddress } from '../../addresses/to-sent-address.ts';
import { buildMark } from '../../sends/build-mark.ts';
import type { GoogleScope } from '../../types.ts';

// The Message-ID that nixie gives a mail or a draft, without angle brackets. The send's key makes it, so
// each attempt writes the same one and a look finds it.
export async function readHeaderID(
  context: Pick<AttemptContext<GoogleScope>, 'key' | 'read'>,
  from: string,
): Promise<string> {
  const mark = await context.read((tx) => Promise.resolve(buildMark(tx, context.key)));

  const sender = toSentAddress(from) ?? from;

  return `${mark}${sender.slice(sender.lastIndexOf('@'))}`;
}
