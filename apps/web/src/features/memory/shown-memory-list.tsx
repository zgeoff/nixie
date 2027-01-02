import { Disclosure, List, Row } from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import type { QueryFunctionContext } from '@tanstack/react-query';
import { useQueries } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { runRead } from '../../system/act/run-read.ts';
import { InlineLink } from '../../system/links/inline-link.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { cutText } from './cut-text.ts';
import { formatScore } from './format-score.ts';

interface ShownVersion {
  readonly itemID: string;
  readonly version: number;
}

export interface ShownMemoryListProps {
  readonly threadID: string;
  readonly versions: readonly ShownVersion[];

  // When the turn ended, which picks the score each memory had then. null while it still works.
  readonly untilMs: number | null;
}

// The most versions one read takes.
const batchSize = 100;

// The memories that a turn was shown, each with its ID, its score and its first line. One opens to its
// whole text as it was then.
export function ShownMemoryList(props: ShownMemoryListProps): ReactNode {
  const nixie = useNixieClient();

  // Read once, so that the query stays the same while the turn works.
  const [openedAtMs] = useState(() => nixie.now());

  // Each entry leaves the page while its words are read again, and comes back open if it was.
  const [opened, setOpened] = useState<Readonly<Record<string, boolean>>>({});

  const versions = [
    ...new Map(props.versions.map((shown) => [formatVersionKey(shown), shown])).values(),
  ];

  const reads = useQueries({
    queries: splitBatches(versions).map((batch) => {
      const input = {
        threadID: props.threadID,
        untilMs: props.untilMs ?? openedAtMs,
        versions: batch,
      };

      return {
        queryKey: [...buildOperationKey('memory.read-versions'), input],

        // Taking the signal before the read starts lets a list that closes cancel it, so the words it
        // holds don't wait for the read to end.
        queryFn: async (context: QueryFunctionContext) => {
          const signal = context.signal;

          const read = await runRead(nixie, 'memory.read-versions', input);

          signal.throwIfAborted();

          return read;
        },

        // A memory you forgot since must not show its words from the last opening.
        gcTime: 0,
      };
    }),
  });

  const found = new Map(
    reads
      .flatMap((read) => read.data?.versions ?? [])
      .map((read) => [formatVersionKey(read), read]),
  );

  const failed = reads.filter((read) => read.isError);

  return (
    <>
      <ReadProblem
        read={{
          isError: failed.length > 0,
          isFetching: failed.some((read) => read.isFetching),
          error: failed[0]?.error,
          refetch: () => {
            for (const read of failed) {
              void read.refetch();
            }
          },
        }}
      >
        The memories did not load.
      </ReadProblem>
      <List aria-label="Memories in view" density="compact">
        {versions.map((version, index) => {
          const key = formatVersionKey(version);
          const read = reads[Math.floor(index / batchSize)];
          const memory = found.get(key);
          const id = memory?.shortID ?? version.itemID;

          // A read that runs again, waits for the network or failed may still hold the words of a
          // memory forgotten since.
          const isCurrent = read?.isSuccess === true && read.fetchStatus === 'idle';
          const text = isCurrent ? (memory?.text ?? null) : null;
          const missing = read?.isError === true ? 'Its text did not load.' : 'Loading…';

          return text === null ? (
            <Row aria-label={id} facts={id} key={key} title={isCurrent ? 'Forgotten' : missing} />
          ) : (
            <li aria-label={id} key={key}>
              <Disclosure
                detail={`${id} · ${formatScore(memory?.score ?? null)}`}
                label={formatFirstLine(text)}
                onToggle={(event) => {
                  const isOpen = event.currentTarget.open;

                  setOpened((before) => ({ ...before, [key]: isOpen }));
                }}
                open={opened[key] === true}
              >
                <p className={css({ whiteSpace: 'pre-wrap' })}>{text}</p>
                <InlineLink search={{ item: version.itemID }} to="/memory">
                  Open in memory
                </InlineLink>
              </Disclosure>
            </li>
          );
        })}
      </List>
    </>
  );
}

function formatVersionKey(shown: ShownVersion): string {
  return `${shown.itemID}@${String(shown.version)}`;
}

function splitBatches(versions: readonly ShownVersion[]): readonly ShownVersion[][] {
  return Array.from({ length: Math.ceil(versions.length / batchSize) }, (_, index) =>
    versions.slice(index * batchSize, (index + 1) * batchSize),
  );
}

const longestLine = 80;

function formatFirstLine(text: string): string {
  const trimmed = text.trim();
  const line = trimmed.split('\n', 1)[0] ?? '';
  const preview = cutText({ value: line, selectionStart: null }, longestLine);

  return preview.length < trimmed.length ? `${preview}…` : preview;
}
