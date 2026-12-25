// A header longer than this, or a mailbox in it, is cut, so a stranger's header can't take long to read.
const MOST_HEADER_CHARS = 32 * 1024;
const MOST_MAILBOX_CHARS = 1000;

// An open quote matches to the end, so each character is read once however many quotes there are.
const quotedPattern = /"(?:[^"\\]|\\.)*(?<end>"|\\?$)/gsu;
const angleAddressPattern = /<(?<angle>[^<>\s]+@[^<>\s]+)>/u;
const bareAddressPattern = /(?<bare>[^\s,;<>"]+@[^\s,;<>"]+)/u;

// The addresses of an address header, lowered, without their display names. A mailbox that has an
// address in angle brackets takes that one, so an address inside its display name never counts.
export function collectAddresses(values: readonly string[]): string[] {
  return values.flatMap((value) =>
    value
      .slice(0, MOST_HEADER_CHARS)
      .replaceAll(quotedPattern, (quoted, end: string) => (end === '"' ? '""' : quoted))
      .split(',')
      .flatMap((mailbox) => {
        const read = mailbox.slice(0, MOST_MAILBOX_CHARS);

        const found =
          angleAddressPattern.exec(read)?.groups?.['angle'] ??
          bareAddressPattern.exec(read)?.groups?.['bare'];

        return found === undefined ? [] : [found.toLowerCase()];
      }),
  );
}
