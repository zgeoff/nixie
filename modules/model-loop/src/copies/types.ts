// How long copies of model requests stay. The oldest go first once they pass either one.
export interface CopyLimits {
  readonly days: number;
  readonly bytes: number;
}

export interface KeptCopy {
  readonly copyID: string;
  readonly atMs: number;
  readonly bytes: number;
}
