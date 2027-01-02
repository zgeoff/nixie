import { defineFeature, done, field } from '@heynixie/kernel';
import type { HealthPort, WiredRead, WiredTx, WorkerContext } from '@heynixie/kernel';
import { threads } from '@heynixie/threads';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { DEFAULT_EVERY_MS, ISSUE_SUBJECT_TYPE } from './constants.ts';
import { createWatchedPart } from './create-watched-part.ts';
import type { WatchedPart } from './create-watched-part.ts';
import { healthReportSchema } from './health-report-schema.ts';
import { HEALTH_MIGRATIONS } from './issues/health-migrations.ts';
import { ISSUE_OFFERS, issueIDField, issueNews } from './issues/issue-news.ts';
import { ISSUES_PROJECTION } from './issues/issues-projection.ts';
import { pickIssueChanges } from './issues/pick-issue-changes.ts';
import { readOpenIssues } from './issues/read-open-issues.ts';
import type { CheckOutcome, OpenIssue } from './issues/types.ts';
import { writeIssueChanges } from './issues/write-issue-changes.ts';
import type { TellIssue } from './issues/write-issue-changes.ts';
import { pickStatus } from './pick-status.ts';
import type { HealthOptions, HealthReport, HealthScope, HealthTables } from './types.ts';

const OWN_PAGE = '/health';

const issueLine = z.strictObject({
  issueID: field.id(ISSUE_SUBJECT_TYPE),
  part: z.string(),
  text: z.string(),
  page: z.string(),
  openedAtMs: field.time(),
});

const readOutput = healthReportSchema.extend({ issues: z.array(issueLine) });

// Runs each check in the background, answers from memory how nixie is, and keeps each open issue. A
// part isn't ready before its first check ends, nor once its last answer is older than three of its
// intervals, so a loop that died leaves no part ready.
export function createHealth(options: HealthOptions) {
  const clock = options.clock;
  const parts = options.checks.map((check) => createWatchedPart(check, clock));

  const names = new Set(parts.map((part) => part.part));

  invariant(names.size === parts.length, 'two health checks name one part');

  // The keys that wait to open, by their part, counted again after a restart.
  const pending = new Map<string, ReadonlyMap<string, number>>();

  // The parts that have an open issue, as the last round left them.
  const open = new Set<string>();

  const readReport = (): HealthReport => {
    const read = parts.map((part) => part.read());

    return {
      status: pickStatus(
        parts.map((part, index) => ({
          weight: part.weight,
          isReady: read[index]?.isReady === true,
        })),
      ),
      parts: read,
    };
  };

  const kit = defineFeature<HealthTables>()({
    name: 'health',
    subjects: { issue: { shortIDPrefix: 'hli', forget: 'never' } },
    migrations: HEALTH_MIGRATIONS,
    uses: {
      messages: threads.messages.use({ issue: issueNews }),
      triggers: threads.triggers.offer<HealthScope, typeof ISSUE_OFFERS>({
        offers: ISSUE_OFFERS,
        readMatchWords: () => Promise.resolve('each platform issue, as it starts and clears'),
      }),
    },
  });

  const tell: TellIssue = (wired, news) =>
    kit.uses.triggers.fire(wired, 'issue', {
      atMs: news.atMs,
      isMatch: () => true,
      message: {
        key: `${news.issueID}/${news.event}`,
        value: {
          issueID: issueIDField.parse(news.issueID),
          part: news.part,
          text: news.text,
          event: news.event,
        },
      },
    });

  const listeners = {
    tell,
    noteChanged: async (wired: WiredTx): Promise<void> => {
      await options.onIssuesChanged?.(wired);
    },
  };

  const readPage = (wired: WiredRead, issue: OpenIssue): Promise<string> => {
    if (issue.threadID !== null && options.readThreadLink !== undefined) {
      return options.readThreadLink(wired, issue.threadID);
    }

    return Promise.resolve(options.pages?.[issue.part] ?? OWN_PAGE);
  };

  const readExplained = (): ReadonlySet<string> =>
    new Set(
      parts
        .filter((part) => open.has(part.part) || (pending.get(part.part)?.size ?? 0) > 0)
        .flatMap((part) => part.explains),
    );

  // Keeps what one run of a part's check says of its issues.
  const writeOutcome = async (
    context: WorkerContext<HealthScope>,
    part: string,
    outcome: CheckOutcome,
  ): Promise<void> => {
    const every = await context.read((tx) => readOpenIssues(tx));

    const picked = pickIssueChanges({
      part,
      open: every.filter((issue) => issue.part === part),
      outcome,
      pending: pending.get(part) ?? new Map(),
      nowMs: clock.now(),
    });

    if (picked.opens.length + picked.changes.length + picked.closes.length > 0) {
      await context.write((tx) => writeIssueChanges(tx, listeners, picked));
    }

    pending.set(part, picked.pending);

    const left = every.filter((issue) => issue.part === part).length;

    if (left - picked.closes.length + picked.opens.length > 0) {
      open.add(part);
    } else {
      open.delete(part);
    }
  };

  const runChecks = async (
    context: WorkerContext<HealthScope>,
    due: readonly WatchedPart[],
  ): Promise<void> => {
    const explained = readExplained();

    const runs = await Promise.all(
      due.map(async (part) => ({
        part: part.part,
        outcome: await part.check({
          closing: context.closing,
          log: context.log,
          read: (port) => context.read((tx) => port(tx.wired)),
          explained,
        }),
      })),
    );

    for (const run of runs) {
      if (run.outcome !== null) {
        await writeOutcome(context, run.part, run.outcome);
      }
    }
  };

  // Closes the issues of each part that no check names, and notes which parts have one open.
  const runStart = async (context: WorkerContext<HealthScope>): Promise<void> => {
    const every = await context.read((tx) => readOpenIssues(tx));

    const gone = every.filter((issue) => !names.has(issue.part));

    if (gone.length > 0) {
      await context.write((tx) =>
        writeIssueChanges(tx, listeners, { opens: [], changes: [], closes: gone }),
      );
    }

    for (const issue of every) {
      if (names.has(issue.part)) {
        open.add(issue.part);
      }
    }
  };

  let hasStarted = false;
  const intervals = options.checks.map((check) => check.everyMs ?? DEFAULT_EVERY_MS);
  const everyMs = Math.min(DEFAULT_EVERY_MS, ...intervals);

  const feature = kit.feature({
    about: 'check what works in nixie and which parts need attention.',
    operations: {
      'health.read': kit.operation({
        description:
          'Returns whether nixie works: one status for the whole, each part with the reason ' +
          "it is not ready or a note, and each open platform issue, which is something nixie can't " +
          'do until it is fixed.',
        input: z.strictObject({}),
        output: readOutput,
        impact: () => ({
          changesData: false,
          undoable: true,
          destinations: [],
          widensAccess: false,
        }),
        describe: () => ({ sentence: 'Read how nixie is', fields: [] }),
        sources: () => [],
        apply: async (tx) => {
          const every = await readOpenIssues(tx);

          const issues = [];

          for (const issue of every) {
            issues.push({
              issueID: issueIDField.parse(issue.issueID),
              part: issue.part,
              text: issue.text,
              page: await readPage(tx.wired, issue),
              openedAtMs: issue.openedAtMs,
            });
          }

          return done({ ...readReport(), issues });
        },
      }),
    },
    projections: [kit.projection(ISSUES_PROJECTION)],
    workers: [
      kit.worker({
        name: 'check',
        everyMs,

        // A pause must hide nothing that broke.
        runsWhileHeld: true,
        work: async (context) => {
          if (!hasStarted) {
            await runStart(context);

            hasStarted = true;
          }

          const due = parts.filter((part) => part.dueAtMs() <= context.atMs);

          // The part that reports workers comes last, so it hears what the others explain now.
          await runChecks(
            context,
            due.filter((part) => !part.reportsWorkers),
          );

          await runChecks(
            context,
            due.filter((part) => part.reportsWorkers),
          );

          return { nextAtMs: Math.min(...parts.map((part) => part.dueAtMs())) };
        },
      }),
    ],
  });

  const status: HealthPort = { readStatus: () => readReport().status };

  const readItems = kit.readPort(async (tx) => {
    const every = await readOpenIssues(tx);

    const items = [];

    for (const issue of every) {
      items.push({
        subject: { type: ISSUE_SUBJECT_TYPE, id: issue.issueID },
        sinceMs: issue.openedAtMs,
        level: 'alert' as const,
        text: issue.text,
        page: await readPage(tx.wired, issue),
        ...(issue.rewordedAtMs === null ? {} : { rewordedAtMs: issue.rewordedAtMs }),
      });
    }

    return { items, nextAtMs: null };
  });

  // The open issues as what waits for you, which notifications tell of. It wakes on no subject type of
  // health, so a distribution that leaves health out still starts, and then nothing waits.
  const waiting = {
    wakesOn: [],
    read: (wired: WiredRead) =>
      wired.readInstalled().subjectTypes.has(ISSUE_SUBJECT_TYPE)
        ? readItems(wired)
        : Promise.resolve({ items: [], nextAtMs: null }),
  };

  return { feature, status, readReport, waiting };
}
