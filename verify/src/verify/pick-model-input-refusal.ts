interface ModelInputCheck {
  readonly contains: string;
  readonly lacks?: string | undefined;
  readonly inSystem?: boolean | undefined;
}

// A refusal never quotes the text in `lacks`, and quotes the input only when no `lacks` was given:
// the forbidden text may sit in it, and the refusal reaches the run's log.
export function pickModelInputRefusal(text: string, check: ModelInputCheck): string | null {
  const part = check.inSystem === true ? 'system prompt' : 'message';

  if (!text.includes(check.contains)) {
    const shown =
      check.lacks === undefined ? `it is ${text}` : `it is ${String(text.length)} characters long`;

    return `the model's last ${part} lacks ${JSON.stringify(check.contains)}; ${shown}`;
  }

  const forbiddenAt = check.lacks === undefined ? -1 : text.indexOf(check.lacks);

  if (forbiddenAt !== -1) {
    return `the model's last ${part} holds the text in --lacks at character ${String(forbiddenAt)} of ${String(text.length)}`;
  }

  return null;
}
