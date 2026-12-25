export {
  MAIL_ADDRESS_PATTERN,
  MOST_ADDRESS_CHARS,
  toMailAddress,
} from './address/to-mail-address.ts';

export { buildOutgoingMail } from './write/build-outgoing-mail.ts';
export type { OutgoingDraft } from './write/build-outgoing-mail.ts';
export { decodeHeaderWords } from './decode/decode-header-words.ts';
export { isMessageIDText } from './write/is-message-id-text.ts';
export { cleanAttachmentName } from './read/clean-attachment-name.ts';
export { collectAddresses } from './read/collect-addresses.ts';
export { decodeCharset } from './decode/decode-charset.ts';
export { parseContentType } from './read/parse-content-type.ts';
export { parseMailHeaders } from './read/parse-mail-headers.ts';
export { parseMail } from './read/parse-mail.ts';
export type { ParsedAttachment, ParsedMail } from './types.ts';
