// A page may hold none of these. A browser opens a connection for a link's hint, whatever the frame's
// policy says, and a frame inside the page would run with none of the wrapper's guards.
const BLOCKED_NAME = /^(?:link|iframe|frame|object|embed)$/iu;

// The markup with each start tag of a blocked element turned into a span. It reads a name as a browser
// does, to the first space, slash or closing bracket, with or without a prefix. It knows no scripts and
// no comments, so it finds a tag wherever a browser could, as one after a bracket that opens none.
export function cleanMarkup(markup: string): string {
  return markup.replaceAll(/<(?<name>[^\s/><]+)/gu, (tag, name: string) => {
    const local = name.slice(name.lastIndexOf(':') + 1);

    return BLOCKED_NAME.test(local) ? '<span' : tag;
  });
}
