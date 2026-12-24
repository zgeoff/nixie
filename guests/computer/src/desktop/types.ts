export interface Desktop {
  readonly stop: () => void;
}

export interface RunningProcess {
  readonly pid: number;
  readonly uid: number;
  readonly argv: readonly string[];
}
