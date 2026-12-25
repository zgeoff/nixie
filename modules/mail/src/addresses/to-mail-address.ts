// Printable ASCII alone, with an ASCII host, because the headers of a mail go out as they are. A domain
// with other letters comes in its punycode form.
export const MAIL_ADDRESS_PATTERN =
  /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~.-]{1,64}@[A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63})+$/u;

// The longest that a mail service takes.
export const MOST_ADDRESS_CHARS = 254;

// The one form of an address, which every check, card and header uses, or null for a text that is no
// address that nixie can write to.
export function toMailAddress(text: string): string | null {
  return text.length <= MOST_ADDRESS_CHARS && MAIL_ADDRESS_PATTERN.test(text)
    ? text.toLowerCase()
    : null;
}
