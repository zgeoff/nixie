import {
  ActionMenu,
  Badge,
  Disclosure,
  FactList,
  Loading,
  Notice,
  PageHeader,
  Stack,
  TextAction,
  VersionLabel,
  VersionLayout,
} from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useContext, useEffect, useRef, useState } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { AfterForgetLines } from '../../system/forget/after-forget-lines.tsx';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { formatOwnerParts } from '../../system/owners/format-owner-parts.ts';
import { SystemSwitch } from '../../system/owners/system-switch.tsx';
import { toWhoseInput } from '../../system/owners/to-whose-input.ts';
import { useItemOwners } from '../../system/owners/use-item-owners.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { WordDiff } from '../../system/text/word-diff.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { ForgottenItemsContext } from './forgotten-items-context.ts';
import { formatMemoryMeta } from './format-memory-meta.ts';
import { MemoryChangeConfirmation } from './memory-change-confirmation.tsx';
import { MemoryEditForm } from './memory-edit-form.tsx';
import { MemoryHistory } from './memory-history.tsx';
import { MemorySources } from './memory-sources.tsx';
import { MemoryWriter } from './memory-writer.tsx';
import type { MemoryChange, MemoryItem, MemoryVersion } from './types.ts';
import { useRefreshMemory } from './use-refresh-memory.ts';

export interface MemoryItemViewProps {
  readonly itemID: string;
  readonly whose?: string | undefined;

  // the link above the title
  readonly back?: ReactNode;
}

interface OpenedChange {
  readonly change: MemoryChange;
  readonly version: number;
  readonly state: MemoryItem['state'];
}

const changeLabels = {
  retire: 'Retire',
  restore: 'Restore',
  forget: 'Forget',
} as const satisfies Record<MemoryChange, string>;

// One item as memory holds it now, with each change the owner may make at the version shown. A
// change made since comes back refused as stale, and the item reads again.
export function MemoryItemView(props: MemoryItemViewProps): ReactNode {
  const nixie = useNixieClient();
  const owners = useItemOwners();
  const isCatchingUp = useCatchingUp('memory.recall');
  const removed = useContext(ForgottenItemsContext);
  const [wasForgotten, setForgotten] = useState(false);
  const isForgotten = wasForgotten || removed.itemIDs.has(props.itemID);
  const title = useRef<HTMLHeadingElement>(null);

  // an older version to read, or null for the item as it is
  const [chosen, setChosen] = useState<number | null>(null);

  // the change the owner opened, with the version shown then, so a read that lands while the
  // confirmation is open can't move the change onto a version the owner never saw
  const [opened, setOpened] = useState<OpenedChange | null>(null);

  useEffect(() => {
    title.current?.focus();
  }, [props.itemID]);

  const read = useQuery({
    ...buildOperationQuery(nixie, 'memory.recall', {
      itemIDs: [props.itemID],
      ...toWhoseInput(props.whose),
      includeRetired: true,
      includeHistory: true,
    }),
    enabled: !isForgotten,
  });

  const found = (read.data?.kind === 'recalled' ? read.data.items : []).find(
    (candidate) => candidate.itemID === props.itemID,
  );

  const item = isForgotten ? undefined : found;
  const changes: MemoryChange[] = [item?.state === 'active' ? 'retire' : 'restore', 'forget'];

  return (
    <>
      <PageHeader
        actions={
          item === undefined || chosen !== null ? null : (
            <ActionMenu
              items={changes.map((change) => ({
                label: changeLabels[change],
                disabled: isCatchingUp,
                onSelect: () => {
                  setOpened({ change, version: item.version, state: item.state });
                },
              }))}
              label="Memory actions"
            />
          )
        }
        back={props.back}
        facts={
          item === undefined
            ? null
            : [item.state === 'retired' ? 'Retired' : null, ...formatOwnerParts(item, owners)]
                .filter((part) => part !== null)
                .join(' · ')
        }
        title={pickWords(item?.gist) ?? 'Memory'}
        titleRef={title}
      />
      {isForgotten ? (
        <>
          <p role="status">The item is forgotten.</p>
          <AfterForgetLines />
        </>
      ) : null}
      {!isForgotten && read.isPending ? <Loading>Loading the item…</Loading> : null}
      {isForgotten ? null : <ReadProblem read={read}>The item did not load.</ReadProblem>}
      {!isForgotten && read.data !== undefined && item === undefined ? (
        <Notice tone="yellow">
          <p role="alert">
            {props.whose === undefined
              ? "This item is forgotten, or nixie can't read its words. Tick it in its list to forget it."
              : 'This item isn’t available in this selection. Check Whose or open it from another list.'}
          </p>
        </Notice>
      ) : null}
      {item === undefined ? null : (
        <MemoryItemBody
          chosen={chosen}
          item={item}
          onVersion={(version) => {
            const next = version === item.version ? null : version;

            setChosen(next);
          }}
        />
      )}
      {item === undefined || opened === null ? null : (
        <MemoryChangeConfirmation
          change={opened.change}
          item={item}
          onClosed={() => {
            setOpened(null);
          }}
          onForgotten={() => {
            removed.onForgotten([props.itemID]);

            setForgotten(true);
          }}
          state={opened.state}
          version={opened.version}
        />
      )}
    </>
  );
}

// A memory can hold empty words, which name nothing.
function pickWords(words: string | null | undefined): string | null {
  return words === undefined || words === '' ? null : words;
}

interface MemoryItemBodyProps {
  readonly item: MemoryItem;
  readonly chosen: number | null;
  readonly onVersion: (version: number) => void;
}

function MemoryItemBody(props: MemoryItemBodyProps): ReactNode {
  const item = props.item;
  const chosen = props.chosen;
  const isCatchingUp = useCatchingUp('memory.recall');
  const mark = usePress('memory.mark-system', item);
  const refresh = useRefreshMemory();
  const version = chosen ?? item.version;
  const versions = (item.history ?? []).filter((entry): entry is MemoryVersion => !entry.isRemoved);
  const shown = versions.find((entry) => entry.version === version);
  const previous = versions.find((entry) => entry.version === version - 1);

  const step = (label: 'Latest version' | 'Newer' | 'Older', to: number | undefined) =>
    to === undefined ? null : (
      <TextAction
        aria-label={label}
        onClick={() => {
          props.onVersion(to);
        }}
        size="note"
        title={label}
      >
        <VersionLabel label={label} />
      </TextAction>
    );

  return (
    <VersionLayout
      current={chosen === null ? null : step('Latest version', item.version)}
      history={<MemoryHistory item={item} onVersion={props.onVersion} version={version} />}
      latest={item.version}
      newer={step('Newer', versions.find((entry) => entry.version > version)?.version)}
      older={step('Older', versions.findLast((entry) => entry.version < version)?.version)}
      version={version}
    >
      {/* the form keeps what you typed while you read an older version */}
      <div hidden={chosen !== null}>
        <Stack>
          <SystemSwitch
            change={async (isSystem) => {
              try {
                await runOperation(mark, {
                  items: [{ itemID: item.itemID, version: item.version }],
                  isSystem,
                });
              } finally {
                await refresh();
              }
            }}
            isDisabled={isCatchingUp}
            isSystem={item.isSystem}
          />
          <PressWait press={mark} />
          <MemoryEditForm item={item} />
          <FactList facts={collectOrigin(item, item.editedAtMs)} />
          <Disclosure label="Memory details">
            <p>{formatMemoryMeta(item)}</p>
            <p>Every agent can use a system memory.</p>
          </Disclosure>
          <MemorySources sources={item.sources} />
        </Stack>
      </div>
      {chosen !== null && shown === undefined ? (
        <p role="status">Version {version} is no longer available.</p>
      ) : null}
      {chosen !== null && shown !== undefined ? (
        <Stack>
          <div>
            <Badge tone="plain">Read only</Badge>
          </div>
          <p className={css({ whiteSpace: 'pre-wrap' })}>{shown.text ?? 'No words kept.'}</p>
          <FactList
            facts={[
              ...collectWords('In one line', shown.gist),
              ...collectWords('Topic', shown.topic),
              ...(shown.untilMs === null
                ? []
                : [{ label: 'True until', value: <ShownTime atMs={shown.untilMs} /> }]),
              ...collectOrigin(shown, shown.atMs),
            ]}
          />
          <MemorySources sources={shown.sources} />
        </Stack>
      ) : null}
      {shown === undefined || previous === undefined ? null : (
        <Disclosure key={version} label={`Changes since version ${previous.version}`}>
          {shown.text === null || previous.text === null ? null : (
            <WordDiff after={shown.text} before={previous.text} />
          )}
          {shown.topic === previous.topic ? null : (
            <p>
              Moved from {previous.topic ?? 'no topic'} to {shown.topic ?? 'no topic'}
            </p>
          )}
        </Disclosure>
      )}
    </VersionLayout>
  );
}

// Who wrote the words and when, and the quote they rest on.
function collectOrigin(written: MemoryItem | MemoryVersion, atMs: number) {
  return [
    ...(written.writtenBy === null
      ? []
      : [{ label: 'Written by', value: <MemoryWriter written={written} /> }]),
    { label: 'Saved', value: <ShownTime atMs={atMs} /> },
    ...(written.quote === undefined ? [] : [{ label: 'Quote', value: <q>{written.quote}</q> }]),
  ];
}

function collectWords(label: string, words: string | null | undefined) {
  const value = pickWords(words);

  return value === null ? [] : [{ label, value }];
}
