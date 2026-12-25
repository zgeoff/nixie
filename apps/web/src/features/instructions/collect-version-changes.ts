import type { ShownText } from './types.ts';

export interface VersionChange {
  readonly part: string | null;
  readonly label: string;
  readonly before: string;
  readonly after: string;

  // gone for a part that this nixie no longer has, which takes no words
  readonly became: 'yours' | 'built-in' | 'gone';
}

// The texts that a version changed, each as it was and as it became. With no earlier version, each of
// your texts is set against the built-in one.
export function collectVersionChanges(
  before: readonly ShownText[],
  after: readonly ShownText[],
): readonly VersionChange[] {
  const parts = new Map([...before, ...after].map((text) => [text.part, text]));

  return [...parts.values()].flatMap((text) => {
    const was = pickYours(before, text.part);
    const is = pickYours(after, text.part);

    return was === is
      ? []
      : [
          {
            part: text.part,
            label: text.label,
            before: was ?? text.builtIn ?? '',
            after: is ?? text.builtIn ?? '',
            became: pickBecame(text, is),
          },
        ];
  });
}

function pickYours(texts: readonly ShownText[], part: string | null): string | null {
  return texts.find((text) => text.part === part)?.yours ?? null;
}

function pickBecame(text: ShownText, is: string | null): VersionChange['became'] {
  if (text.part !== null && text.builtIn === null) {
    return 'gone';
  }

  return is === null ? 'built-in' : 'yours';
}
