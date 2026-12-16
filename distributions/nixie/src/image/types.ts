export interface RunResult {
  readonly exitCode: number;
  readonly output: string;
}

// What the image check saw. Each run is one container on the same store, in order.
export interface ImageObservations {
  readonly user: string;
  readonly appFiles: readonly string[];
  readonly install: RunResult;
  readonly reinstall: RunResult;
  readonly start: RunResult;
  readonly restart: RunResult;
  readonly wrongKey: RunResult;
  readonly missingKey: RunResult;

  // The two container runs on the host-seeded store, whose texts are read below.
  readonly deliveryRuns: readonly RunResult[];

  // The texts the reminders sender posted, read on the host after each container run.
  readonly delivered: readonly string[];
  readonly deliveredAfterRestart: readonly string[];
}
