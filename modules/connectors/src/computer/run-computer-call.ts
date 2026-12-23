import type { JSONObject } from '@heynixie/log/records';
import type { DirectResult, ToolRun } from '@heynixie/tools/definition';
import type { ComputerReply, ComputerRequest } from '@heynixie/wire/computer';
import { makeTypedExemption } from '../page/make-typed-exemption';
import { refuseFetchURL } from '../page/refuse-fetch-url';
import type { SecretScan } from '../page/secret-scan';
import { noSecretGuard } from '../utils/secret-guard';
import type { ComputerToolOptions } from './computer-tool-options';
import type { ChallengeReason } from './finish-challenge';
import { finishChallenge } from './finish-challenge';
import type { CallResult, ComputerScan, ScanVerdict } from './types';

export type ComputerOutcome =
  | {
      readonly kind: 'reply';
      readonly reply: Exclude<ComputerReply, { kind: 'failed' }>;

      // why a challenge the tab showed reached the result instead of being solved; absent when the
      // tab showed none or the solver answered it
      readonly challengeReason?: ChallengeReason;
    }
  | { readonly kind: 'refused'; readonly result: DirectResult };

export interface ComputerCallInput {
  readonly run: ToolRun;
  readonly request: ComputerRequest;
  readonly timeoutMs: number;

  // the URL the owner typed or the model named, whose typed copy exempts it from the secret scan
  readonly namedURL: string | null;
}

// A refusal that changed nothing: the code, and a sentence that says what to change.
export function refuseComputer(
  code: string,
  message: string,
  fields: JSONObject = {},
): DirectResult {
  return { result: { refused: { code, message, ...fields } }, refusalCode: code };
}

// Sends one request to the computer and sorts the answer into a reply or a refusal. A tab that
// shows a widget a solver can answer is solved first, out of the assistant's sight.
export async function runComputerCall(
  options: ComputerToolOptions,
  input: ComputerCallInput,
): Promise<ComputerOutcome> {
  const outcome = await sendComputerCall(options, input);

  return finishChallenge(options, input, outcome, sendComputerCall);
}

async function sendComputerCall(
  options: ComputerToolOptions,
  input: ComputerCallInput,
): Promise<ComputerOutcome> {
  const scan: SecretScan = {
    findSecret: options.findSecret,
    logger: options.logger,
    isExempt:
      input.namedURL === null
        ? () => Promise.resolve(false)
        : makeTypedExemption({
            isOwnerTyped: options.isOwnerTyped,
            run: input.run,
            namedURL: input.namedURL,
            covers: options.fetch.secretTypedURLCovers,
          }),
  };

  const result = await options.computer.call({
    request: input.request,
    timeoutMs: input.timeoutMs,
    ...makeRequestScans(options, scan),
  });

  return sortCallResult(result);
}

// The scans of a queued action, which has no typed URL to exempt.
export function makeActionScans(options: ComputerToolOptions): {
  readonly scan: ComputerScan;
  readonly scanText: ComputerScan;
  readonly scanCookies: ComputerScan;
} {
  return makeUnexemptScans(options);
}

// The scans of a request that no call made. They exempt nothing, and a refusal writes no record.
export function makeUnexemptScans(
  options: Pick<ComputerToolOptions, 'findSecret' | 'findOwnSecret' | 'logger' | 'readGuard'>,
): {
  readonly scan: ComputerScan;
  readonly scanText: ComputerScan;
  readonly scanCookies: ComputerScan;
} {
  const scan: SecretScan = {
    findSecret: options.findSecret,
    logger: options.logger,
    isExempt: () => Promise.resolve(false),
  };

  return makeRequestScans(options, scan);
}

function makeRequestScans(
  options: Pick<ComputerToolOptions, 'findOwnSecret' | 'logger' | 'readGuard'>,
  scan: SecretScan,
): { scan: ComputerScan; scanText: ComputerScan; scanCookies: ComputerScan } {
  const browser: SecretScan = {
    findSecret: options.findOwnSecret,
    logger: options.logger,
    isExempt: () => Promise.resolve(false),
  };

  return {
    scan: (url, source) => {
      const checks = source === 'browser' ? browser : scan;

      return scanURL(url, checks, options.readGuard);
    },
    scanText: (text, source) => {
      if (source === 'browser') {
        return scanBrowserText(text, browser, options.readGuard);
      }

      // The vault checks the fill's destination, fields and card codes itself.
      const checks = source === 'fill' ? browser : scan;

      return scanText(text, checks);
    },
    scanCookies: (text) => scanCookies(text, options),
  };
}

// Asks the computer to move the disks of an earlier release, and refuses the tool until it has.
export async function refuseUntilMoved(options: ComputerToolOptions): Promise<DirectResult | null> {
  const gate = await options.computer.settleMove();

  if (gate === 'ready') {
    return null;
  }

  return gate === 'busy'
    ? refuseComputer('BUSY', 'another call is using the computer; try again in a moment')
    : refuseComputer(
        'COMPUTER_MOVING',
        'the computer is moving to a new disk and cannot be used yet; try again in a few minutes',
      );
}

async function scanURL(
  url: string,
  scan: SecretScan,
  readGuard: ComputerToolOptions['readGuard'],
): Promise<ScanVerdict> {
  const reason = await refuseFetchURL(url, scan);

  if (reason !== null) {
    return { kind: 'refuse', reason };
  }

  const guarded = await readGuard?.().readURLRefusal(url);

  const guardReason = guarded ?? null;

  return guardReason === null ? { kind: 'pass' } : { kind: 'refuse', reason: guardReason };
}

const contentRefusalEvent = 'computer.secret_refused';

async function scanBrowserText(
  text: string,
  scan: SecretScan,
  readGuard: ComputerToolOptions['readGuard'],
): Promise<ScanVerdict> {
  const verdict = await scanText(text, scan);

  if (verdict.kind === 'refuse' || readGuard === undefined) {
    return verdict;
  }

  const held = await readGuard().probeBrowserSecret(text);

  if (!held) {
    return verdict;
  }

  scan.logger(contentRefusalEvent, { rule: 'stored-secret' });

  return { kind: 'refuse', reason: 'the request holds a stored secret, so it was not sent' };
}

// The headers and body of a request never hold a URL the owner typed, so no exemption applies.
function scanText(text: string, scan: SecretScan): Promise<ScanVerdict> {
  const found = scan.findSecret(text);

  if (found === null) {
    return Promise.resolve({ kind: 'pass' });
  }

  scan.logger(contentRefusalEvent, { rule: found.rule });

  return Promise.resolve({
    kind: 'refuse',
    reason: `the request holds a secret (rule ${found.rule}), so it was not sent`,
  });
}

const storedCookieReason = 'the request’s cookies hold a stored secret, so it was not sent';

// A browser request's Cookie header gets no public rule, because public rules match ordinary
// cookies, such as a shop's cart cookie, and would block every later request to the site. It is
// refused when it holds one of the user's own values or a stored secret, in any form either covers.
async function scanCookies(
  text: string,
  options: Pick<ComputerToolOptions, 'findOwnSecret' | 'logger' | 'readGuard'>,
): Promise<ScanVerdict> {
  const found = options.findOwnSecret(text);

  if (found !== null) {
    options.logger(contentRefusalEvent, { rule: found.rule });

    return {
      kind: 'refuse',
      reason: `the request holds a secret (rule ${found.rule}), so it was not sent`,
    };
  }

  const scrub = await (options.readGuard?.() ?? noSecretGuard).readScrubber();

  if (scrub(text) === text) {
    return { kind: 'pass' };
  }

  options.logger(contentRefusalEvent, { rule: 'stored-secret' });

  return { kind: 'refuse', reason: storedCookieReason };
}

export function sortCallResult(result: CallResult): ComputerOutcome {
  if (result.status === 'busy') {
    return refused('BUSY', 'another call is using the computer; try again in a moment');
  }

  if (result.status === 'moving') {
    return refused(
      'COMPUTER_MOVING',
      'the computer is moving to a new disk and cannot be used yet; try again in a few minutes',
    );
  }

  if (result.status === 'out_of_memory') {
    return refused(
      'OUT_OF_MEMORY',
      'the computer ran out of memory and a process was stopped; a browser tab may be closed, and the files on its disk are kept',
      { sandbox: 'computer' },
    );
  }

  if (result.status === 'failed') {
    return refused('COMPUTER_FAILED', `the computer stopped answering: ${result.message}`);
  }

  if (result.reply.kind !== 'failed') {
    return { kind: 'reply', reply: result.reply };
  }

  if (result.reply.reason === 'navigation_refused') {
    return refused('SECRET_REFUSED', result.reply.message ?? 'the browser refused the navigation');
  }

  if (result.refusal !== null) {
    return refused('SECRET_REFUSED', result.refusal);
  }

  return refused(
    result.reply.reason.toUpperCase(),
    result.reply.message ?? `the computer refused the call: ${result.reply.reason}`,
  );
}

function refused(code: string, message: string, fields: JSONObject = {}): ComputerOutcome {
  return { kind: 'refused', result: refuseComputer(code, message, fields) };
}
