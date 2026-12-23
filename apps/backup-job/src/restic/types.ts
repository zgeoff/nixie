export interface ResticCall {
  readonly command: readonly string[];
  readonly env: Readonly<Record<string, string>>;

  // The file that restic reads as its input, or null for none.
  readonly stdinPath: string | null;
}

export interface ResticEnd {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

// Runs restic to its end.
export type StartRestic = (call: ResticCall) => Promise<ResticEnd>;
