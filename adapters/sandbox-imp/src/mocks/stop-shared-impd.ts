interface HeldStop {
  readonly file: string;
  readonly stop: () => Promise<void>;
}

const stopsHeld: HeldStop[] = [];

// Bun.main names the test file that is running, so each stop records the file whose test started
// its impd.
export function registerSharedImpdStop(stop: () => Promise<void>): void {
  stopsHeld.push({ file: Bun.main, stop });
}

// Each stop restores the WebSocket class that was global when its impd started, so the stops run
// in the reverse of the order that the impds started.
export async function stopSharedImpd(): Promise<void> {
  const stops = stopsHeld.splice(0).toReversed();

  for (const held of stops) {
    await held.stop();
  }
}

// A bun test run of one worker runs a preload's afterAll once, after its last file, so a test of
// the next file stops the impds that an earlier file left running. Their log capture holds
// LogTape's global config, which a later file's `startLineLog` can't then set.
export async function stopSharedImpdOfEarlierFile(): Promise<void> {
  if (stopsHeld.some((held) => held.file !== Bun.main)) {
    await stopSharedImpd();
  }
}
