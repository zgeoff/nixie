export interface SecretMatch {
  // The rule that matched a value nixie keeps.
  readonly rule: string;
}

export interface ScanOptions {
  // Whether the text is an address. Its host leaves in lower case, so a kept value counts there in
  // any letter case.
  readonly isAddress?: boolean;
}
