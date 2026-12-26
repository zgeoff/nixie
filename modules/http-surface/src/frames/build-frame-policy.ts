import type { FramePolicy } from '../types.ts';

const DIRECTIVES = [
  { name: 'scripts', directive: 'script-src', isInline: true, isDataAllowed: false },
  { name: 'styles', directive: 'style-src', isInline: true, isDataAllowed: false },
  { name: 'images', directive: 'img-src', isInline: false, isDataAllowed: true },
  { name: 'fonts', directive: 'font-src', isInline: false, isDataAllowed: true },
  { name: 'connects', directive: 'connect-src', isInline: false, isDataAllowed: false },
] as const;

type BuiltPolicy =
  | { readonly kind: 'built'; readonly policy: string }
  | { readonly kind: 'refused'; readonly directive: string };

// The content security policy of an HTML page in a frame. A source that is no whole origin refuses
// the page, because one with a space or a semicolon in it could add a directive of its own. Pictures
// and fonts may also come from the page itself, as data: addresses, which send no request.
export function buildFramePolicy(policy: FramePolicy | undefined): BuiltPolicy {
  const directives = ["default-src 'none'"];

  for (const kind of policy === undefined ? [] : DIRECTIVES) {
    const named = policy?.[kind.name] ?? [];

    const isAllowed = named.every(
      (source) => isWholeOrigin(source) || (kind.isDataAllowed && source === 'data:'),
    );

    if (!isAllowed) {
      return { kind: 'refused', directive: kind.directive };
    }

    const sources = [...(kind.isInline ? ["'unsafe-inline'"] : []), ...named];

    if (sources.length > 0) {
      directives.push(`${kind.directive} ${sources.join(' ')}`);
    }
  }

  return {
    kind: 'built',
    policy: [
      ...directives,
      "base-uri 'none'",
      "form-action 'none'",
      "frame-ancestors 'self'",
      'sandbox allow-scripts',
    ].join('; '),
  };
}

// A scheme, a host and a port at most. The URL parser alone lets a host hold a semicolon or a star.
const WHOLE_ORIGIN = /^(?:https?|wss?):\/\/(?:[a-z\d.-]+|\[[\da-f:.]+\])(?::\d+)?$/u;

function isWholeOrigin(origin: string): boolean {
  return WHOLE_ORIGIN.test(origin) && URL.canParse(origin) && new URL(origin).origin === origin;
}
