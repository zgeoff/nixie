// What the served run saw while it was up: the client page, the texts the owner read back after
// posting one through the API and one in the browser, the status a wrong token got, and whether the
// browser showed its post.
export interface ServedObservations {
  readonly run: RunResult;
  readonly url: string;
  readonly page: string;
  readonly texts: readonly string[];
  readonly refusedStatus: number | null;
  readonly isShownInBrowser: boolean;
}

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

  // nixie check-encoder in the image, on the encoder it carries.
  readonly encoderCheck: RunResult;

  // A run with an owner token, which serves the API and the web client on loopback.
  readonly served: ServedObservations;

  // The two container runs on the host-seeded store, whose texts are read below.
  readonly deliveryRuns: readonly RunResult[];

  // The texts the reminders sender posted, read on the host after each container run.
  readonly delivered: readonly string[];
  readonly deliveredAfterRestart: readonly string[];
}
