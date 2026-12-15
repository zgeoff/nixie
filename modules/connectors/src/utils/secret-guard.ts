// What keeps a stored secret out of a model's reach. The composition root binds the feature that
// holds the secrets, and the computer calls it without knowing that feature.
export interface SecretGuard {
  // Checks browser traffic outside a guarded fill, where short card codes match ordinary numbers.
  readonly probeBrowserSecret: (text: string) => Promise<boolean>;

  // A function that replaces each stored secret that a text holds with the marker that names it. It
  // reads the secrets once, so a caller that scrubs many texts, such as the fields of a record,
  // reads once.
  readonly readScrubber: () => Promise<(text: string) => string>;

  // The reason a request to this URL is refused, or null: a URL that carries a stored secret to a
  // host outside the origins of the entry that holds it
  readonly readURLRefusal: (url: string) => Promise<string | null>;
}

export const noSecretGuard: SecretGuard = {
  probeBrowserSecret: () => Promise.resolve(false),
  readScrubber: () => Promise.resolve((text) => text),
  readURLRefusal: () => Promise.resolve(null),
};
