import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useContext, useEffect, useRef, useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { ActionMenu } from '../../system/design/action-menu/action-menu.tsx';
import { Disclosure } from '../../system/design/disclosure/disclosure.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { VersionLabel, VersionLayout } from '../../system/design/version-layout/version-layout.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { AfterForgetLines } from '../../system/forget/after-forget-lines.tsx';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { formatOwnerParts } from '../../system/owners/format-owner-parts.ts';
import { SystemSwitch } from '../../system/owners/system-switch.tsx';
import { toWhoseInput } from '../../system/owners/to-whose-input.ts';
import { useItemOwners } from '../../system/owners/use-item-owners.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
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
}

// One item as memory holds it now, with each change the owner may make at the version shown. A
// change made since comes back refused as stale, and the item reads again.
export function MemoryItemView(props: MemoryItemViewProps): ReactNode {
  const nixie = useNixieClient();
  const [forgotten, setForgotten] = useState<true | null>(null);
  const removed = useContext(ForgottenItemsContext);
  const isForgotten = forgotten !== null || removed.itemIDs.has(props.itemID);
  const panel = useRef<HTMLElement>(null);

  useEffect(() => {
    panel.current?.focus();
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

  const item = (read.data?.kind === 'recalled' ? read.data.items : []).find(
    (candidate) => candidate.itemID === props.itemID,
  );

  return (
    <section className={pageStyles.stack} aria-label="Opened item" ref={panel} tabIndex={-1}>
      {isForgotten ? <p role="status">The item is forgotten.</p> : null}
      {isForgotten ? <AfterForgetLines /> : null}
      {!isForgotten && read.isPending ? (
        <p className={pageStyles.muted}>Loading the item…</p>
      ) : null}
      {!isForgotten && read.isError ? (
        <div className={pageStyles.actions}>
          <p role="alert">The item did not load. {describeRequestError(read.error)}</p>
          <Pressable
            kind="plain"
            size="small"
            label="Reload item"
            onClick={() => {
              void read.refetch();
            }}
          />
        </div>
      ) : null}
      {!isForgotten && read.isSuccess && item === undefined ? (
        <p role="alert">
          {props.whose === undefined
            ? "This item is forgotten, or nixie can't read its words. Tick it in its list to forget it."
            : 'This item isn’t available in this selection. Check Whose or open it from another list.'}
        </p>
      ) : null}
      {isForgotten || item === undefined ? null : (
        <MemoryItemBody
          item={item}
          onForgotten={() => {
            removed.onForgotten([props.itemID]);

            setForgotten(true);
          }}
        />
      )}
    </section>
  );
}

interface MemoryItemBodyProps {
  readonly item: MemoryItem;
  readonly onForgotten: () => void;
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

function MemoryItemBody(props: MemoryItemBodyProps): ReactNode {
  const item = props.item;
  const isCatchingUp = useCatchingUp('memory.recall');
  const owners = useItemOwners();
  const mark = usePress('memory.mark-system', item);
  const refresh = useRefreshMemory();

  // the change the owner opened, with the version shown then, so a read that lands while the
  // confirmation is open can't move the change onto a version the owner never saw
  const [openedChange, setOpenedChange] = useState<OpenedChange | null>(null);
  const changes: MemoryChange[] = [item.state === 'active' ? 'retire' : 'restore', 'forget'];
  const [chosen, setChosen] = useState<number | null>(null);
  const version = chosen ?? item.version;
  const versions = (item.history ?? []).filter((entry): entry is MemoryVersion => !entry.isRemoved);
  const shown = versions.find((entry) => entry.version === version);
  const previous = versions.find((entry) => entry.version === version - 1);
  const older = versions.findLast((entry) => entry.version < version);
  const newer = versions.find((entry) => entry.version > version);

  const choose = (number: number) => {
    const next = number === item.version ? null : number;

    setChosen(next);
  };

  return (
    <VersionLayout
      latest={item.version}
      version={version}
      history={<MemoryHistory item={item} version={version} onVersion={choose} />}
      older={
        older === undefined ? null : (
          <button
            type="button"
            aria-label="Older"
            title="Older"
            onClick={() => {
              choose(older.version);
            }}
          >
            <VersionLabel label="Older" />
          </button>
        )
      }
      newer={
        newer === undefined ? null : (
          <button
            type="button"
            aria-label="Newer"
            title="Newer"
            onClick={() => {
              choose(newer.version);
            }}
          >
            <VersionLabel label="Newer" />
          </button>
        )
      }
      current={
        chosen === null ? null : (
          <button
            type="button"
            aria-label="Latest version"
            title="Latest version"
            onClick={() => {
              setChosen(null);
            }}
          >
            <VersionLabel label="Latest version" />
          </button>
        )
      }
    >
      <div hidden={chosen !== null}>
        <div className={pageStyles.stack}>
          <div className={pageStyles.rowHeader}>
            <div className={pageStyles.actions}>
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
              <span className={pageStyles.muted}>
                {item.state === 'retired' ? 'Retired' : null}{' '}
                {formatOwnerParts(item, owners).join(' · ')}
              </span>
            </div>
            <ActionMenu
              label="Memory actions"
              items={changes.map((next) => ({
                label: changeLabels[next],
                disabled: isCatchingUp,
                onSelect: () => {
                  setOpenedChange({ change: next, version: item.version, state: item.state });
                },
              }))}
            />
          </div>
          <PressWait press={mark} />
          <MemoryEditForm item={item} />
          <p className={pageStyles.muted}>
            <MemoryWriter written={item} /> · <ShownTime atMs={item.editedAtMs} />
          </p>
          <Disclosure label="Memory details">
            <p>{formatMemoryMeta(item)}</p>
            <p>Every agent can use a system memory.</p>
          </Disclosure>
          {item.quote === undefined ? null : <q>{item.quote}</q>}
          <MemorySources sources={item.sources} />
          {openedChange === null ? null : (
            <MemoryChangeConfirmation
              change={openedChange.change}
              item={item}
              onClosed={() => {
                setOpenedChange(null);
              }}
              version={openedChange.version}
              state={openedChange.state}
              onForgotten={props.onForgotten}
            />
          )}
        </div>
      </div>
      {chosen !== null && shown === undefined ? (
        <p role="status">Version {version} is no longer available.</p>
      ) : null}
      {chosen !== null && shown !== undefined ? (
        <div className={pageStyles.stack}>
          <span className={pageStyles.muted}>
            Read only · <ShownTime atMs={shown.atMs} /> · <MemoryWriter written={shown} />
          </span>
          <p className={css({ whiteSpace: 'pre-wrap', textStyle: 'panelField' })}>
            {shown.text ?? 'No words kept.'}
          </p>
          {shown.gist !== null && shown.gist !== '' ? <p>{shown.gist}</p> : null}
          {shown.topic !== null && shown.topic !== '' ? <p>Topic · {shown.topic}</p> : null}
          {shown.untilMs === null ? null : (
            <p>
              True until <ShownTime atMs={shown.untilMs} />
            </p>
          )}
          {shown.quote === undefined ? null : <q>{shown.quote}</q>}
          <MemorySources sources={shown.sources} />
        </div>
      ) : null}
      {shown === undefined || previous === undefined ? null : (
        <Disclosure key={version} label={`Changes since version ${previous.version}`}>
          {shown.text === null || previous.text === null ? null : (
            <WordDiff before={previous.text} after={shown.text} />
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
