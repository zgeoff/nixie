interface CardSecret {
  readonly number: string;
  readonly expiry: string;
  readonly code: string;
}

// The revealed card as one line that the page shows until the user hides it
export function formatCardSecret(secret: CardSecret): string {
  return `${secret.number} · ${secret.expiry} · ${secret.code}`;
}
