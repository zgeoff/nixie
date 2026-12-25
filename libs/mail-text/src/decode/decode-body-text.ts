import { decodeBodyBytes } from './decode-body-bytes.ts';
import { decodeCharset } from './decode-charset.ts';

export function decodeBodyText(body: string, encoding: string, charset: string): string {
  return decodeCharset(decodeBodyBytes(body, encoding), charset);
}
