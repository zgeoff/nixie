// Printable ASCII alone, with an ASCII host, because the headers of a mail go out as they are. A domain
// with other letters comes in its punycode form, and one that ends in a number is an IP address. The two
// signs / and * are left out, because the list of your places reads no address with one.
export const MAIL_ADDRESS_PATTERN =
  /^[A-Za-z0-9!#$%&'+=?^_`{|}~.-]{1,64}@(?:[A-Za-z0-9-]{1,63}\.)+(?=[A-Za-z0-9-]*[A-Za-z])[A-Za-z0-9-]{1,63}$/u;

// The longest that a mail service takes.
export const MOST_ADDRESS_CHARS = 254;

// The one form of an address, which every check, card and header uses, or null for a text that is no
// address that nixie can write to.
export function toMailAddress(text: string): string | null {
  if (text.length > MOST_ADDRESS_CHARS || !MAIL_ADDRESS_PATTERN.test(text)) {
    return null;
  }

  const address = text.toLowerCase();
  const domain = address.slice(address.lastIndexOf('@') + 1);

  // A name that a browser refuses or reads as another, such as broken punycode, is no domain.
  return URL.parse(`http://${domain}`)?.hostname === domain ? address : null;
}
