interface ModelInputCheck {
  readonly contains: string;
  readonly lacks?: string | undefined;
}

// The input of the model's last request must hold the text the journey waits for, and none of the
// text it must never reach the model.
export function pickModelInputRefusal(text: string, check: ModelInputCheck): string | null {
  if (!text.includes(check.contains)) {
    return `the model's last input lacks ${JSON.stringify(check.contains)}; it is ${text}`;
  }

  if (check.lacks !== undefined && text.includes(check.lacks)) {
    return `the model's last input holds ${JSON.stringify(check.lacks)}; it is ${text}`;
  }

  return null;
}
