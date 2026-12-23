import type { FramePolicy } from '../types.ts';

const DIRECTIVES = [
  ['scripts', 'script-src', true],
  ['styles', 'style-src', true],
  ['images', 'img-src', false],
  ['fonts', 'font-src', false],
  ['connects', 'connect-src', false],
] as const;

type BuiltPolicy =
  | { readonly kind: 'built'; readonly policy: string }
  | { readonly kind: 'refused'; readonly directive: string };

// The content security policy of an HTML page in a frame. A source that is no whole origin refuses
// the page, because one with a space or a semicolon in it could add a directive of its own.
export function buildFramePolicy(policy: FramePolicy | undefined): BuiltPolicy {
  const directives = ["default-src 'none'"];

  for (const [name, directive, isInline] of policy === undefined ? [] : DIRECTIVES) {
    const origins = policy?.[name] ?? [];

    if (!origins.every((origin) => isWholeOrigin(origin))) {
      return { kind: 'refused', directive };
    }

    const sources = [...(isInline ? ["'unsafe-inline'"] : []), ...origins];

    if (sources.length > 0) {
      directives.push(`${directive} ${sources.join(' ')}`);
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
