import { onTestFinished } from 'bun:test';
import type { ComputerToolOptions } from '@heynixie/connectors/computer';
import { startComputer } from '@heynixie/connectors/computer';
import { buildStubSandboxAdapter } from '@heynixie/connectors/test-utils';
import type { ComputerReply, ComputerRequest } from '@heynixie/wire/computer';
import { runComputerGuest } from '@heynixie/wire/computer';

// What the stand-in guest answers: the tab it shows, and the reply to a fill
export interface TestGuestState {
  origin: string;
  url: string;
  fillReply: ComputerReply;

  // while set, a fill waits for it before the guest answers, so the computer stays in use
  holdFill: Promise<void> | null;

  // each request the guest got, in order
  readonly requests: ComputerRequest[];
}

// A computer whose guest is a stand-in that shows one tab and answers a fill as the test says. The
// real guest has its own browser tests, so this one only records what the server sent it.
export async function startTestComputer(
  log: ComputerToolOptions['log'],
  initial: Pick<TestGuestState, 'origin' | 'url' | 'fillReply'>,
) {
  const state: TestGuestState = { ...initial, holdFill: null, requests: [] };

  const adapter = buildStubSandboxAdapter(async (stdin, stdout) => {
    await runComputerGuest(
      { input: stdin, write: (bytes) => stdout.write(bytes) },
      (request) => {
        state.requests.push(request);

        return answer(state, request);
      },
      10_000_000,
    );

    return 0;
  });

  const computer = startComputer({
    adapter,
    image: 'computer-image',
    argv: ['guest'],
    scans: {
      scan: () => Promise.resolve({ kind: 'pass' as const }),
      scanText: () => Promise.resolve({ kind: 'pass' as const }),
    },
    deniedRanges: [],
    timeZone: 'UTC',
    logger: () => {},

    // a call that finds the computer in use answers busy at once, as a test of a retry needs
    turnWaitMs: 50,
  });

  onTestFinished(() => computer.stop());

  const options: ComputerToolOptions = {
    computer,
    log,
    findSecret: () => null,
    isOwnerTyped: () => Promise.resolve(false),
    logger: () => {},
    deniedRanges: [],
    fetch: {
      limits: { bodyBytes: 1000, timeoutMs: 1000, redirects: 1, textBytes: 1000, imageBytes: 1000 },
      linkPathChars: 24,
      pageStoreBytes: 1_000_000,
      imageLongEdge: 1000,
      secretTypedURLCovers: 'redirects',
    },
  };

  // the first call starts the guest, and a start forgets the tabs, so the tab joins after it
  await computer.call({
    request: { op: 'origin', tab: 'g1' },
    timeoutMs: 10_000,
    scan: () => Promise.resolve({ kind: 'pass' as const }),
    scanText: () => Promise.resolve({ kind: 'pass' as const }),
  });

  state.requests.length = 0;

  return { state, options, tab: computer.tabs.add('g1') };
}

async function answer(state: TestGuestState, request: ComputerRequest): Promise<ComputerReply> {
  if (request.op === 'origin') {
    return { kind: 'origin', ok: true, origin: state.origin, url: state.url };
  }

  await state.holdFill;

  return state.fillReply;
}
