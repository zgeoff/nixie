import {
  ConfirmDialog,
  Dialog,
  Empty,
  List,
  Loading,
  Pressable,
  Row,
  SearchForm,
  Section,
} from '@heynixie/design-system';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { buildSearchOptions } from '../../system/act/build-search-options.ts';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { runRead } from '../../system/act/run-read.ts';
import { InlineLink } from '../../system/links/inline-link.ts';
import type { SubjectRef } from '../../system/modules/types.ts';
import { useWebModules } from '../../system/modules/use-web-modules.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { ChangeStatus } from './change-status.tsx';
import type { LinkedMemory, MomentPartProps } from './types.ts';
import { useLastMemories } from './use-last-memories.ts';
import { useMomentChange } from './use-moment-change.ts';
import { useMomentSearch } from './use-moment-search.ts';

interface MomentLinksProps extends MomentPartProps {
  // null in an app without memory
  readonly memory: LinkedMemory | null;
}

// The memories that the moment explains. An app without memory, or a session that may not read it, has
// none to show.
export function MomentLinks(props: MomentLinksProps): ReactNode {
  const memory = props.memory;
  const modules = useWebModules();

  return memory !== null && modules.some((module) => module.name === memory.module) ? (
    <LinkedMemories memory={memory} moment={props.moment} />
  ) : null;
}

interface LinkedMemoriesProps extends MomentPartProps {
  readonly memory: LinkedMemory;
}

function LinkedMemories(props: LinkedMemoriesProps): ReactNode {
  const memory = props.memory;
  const moment = props.moment;
  const [isPicking, setPicking] = useState(false);
  const [asked, setAsked] = useState<SubjectRef | null>(null);

  const close = () => {
    setAsked(null);
  };

  const change = useMomentChange('moments.unlink', moment, close);

  // one that this session may not open has no ID, and the user's session opens them all
  const items = moment.items.flatMap((item) =>
    item.subject.type === memory.type && 'id' in item.subject
      ? [{ ...item, subject: item.subject }]
      : [],
  );

  return (
    <Section
      actions={
        <Pressable
          label="Link a memory"
          kind="plain"
          size="small"
          onClick={() => {
            setPicking(true);
          }}
        />
      }
      size="group"
      title="Linked memories"
    >
      {items.length === 0 ? (
        <Empty>No memory links to this moment.</Empty>
      ) : (
        <List density="compact">
          {items.map((item) => {
            const shortID = item.shortID ?? item.subject.id;

            return (
              <Row
                aria-label={item.words ?? shortID}
                end={
                  <Pressable
                    label="Remove the link"
                    size="small"
                    kind="plain"
                    disabled={change.isOff}
                    onClick={() => {
                      setAsked(item.subject);
                    }}
                  />
                }
                facts={item.words === null ? 'nixie cannot read this memory.' : shortID}
                key={item.subject.id}
                title={
                  <InlineLink search={{ item: item.subject.id }} to={memory.to}>
                    {item.words ?? shortID}
                  </InlineLink>
                }
              />
            );
          })}
        </List>
      )}
      {asked === null ? null : (
        <ConfirmDialog
          cancelLabel="Keep"
          confirmLabel="Remove"
          heading="Remove this link?"
          isDisabled={change.isOff}
          isPending={change.isBusy}
          onCancel={close}
          onConfirm={() => {
            change.send({ momentID: moment.momentID, itemID: asked });
          }}
          status={<ChangeStatus change={change} />}
        >
          The memory and the moment both stay.
        </ConfirmDialog>
      )}
      {isPicking ? (
        <MemoryPicker
          linkedIDs={items.map((item) => item.subject.id)}
          moment={moment}
          onClosed={() => {
            setPicking(false);
          }}
        />
      ) : null}
    </Section>
  );
}

interface MemoryPickerProps extends MomentPartProps {
  readonly linkedIDs: readonly string[];
  readonly onClosed: () => void;
}

function MemoryPicker(props: MemoryPickerProps): ReactNode {
  const nixie = useNixieClient();
  const change = useMomentChange('moments.link', props.moment, props.onClosed);
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');

  useMomentSearch(text, query, setQuery);

  const isCurrent = query !== '' && text.trim() === query;
  const search = buildSearchOptions(props.moment.momentID);

  const found = useQuery({
    ...buildOperationQuery(nixie, 'moments.find-items', { query }),
    queryFn: (context) =>
      runRead(nixie, 'moments.find-items', { query }, { signal: context.signal }),
    enabled: isCurrent,
    ...search,
    meta: { ...search.meta, hidesOldOnFailure: true },
  });

  const last = useLastMemories(query, found);
  const shown = found.data ?? (found.isError ? last : undefined);

  const matches =
    text.trim() === ''
      ? undefined
      : shown?.items.filter((item) => !props.linkedIDs.includes(item.subject.id));

  return (
    <Dialog
      footer={
        <Pressable
          label="Close"
          kind="plain"
          size="medium"
          onClick={props.onClosed}
          disabled={change.isBusy}
        />
      }
      heading="Link a memory"
      size="form"
      status={<ChangeStatus change={change} />}
      onDismiss={change.isBusy ? null : props.onClosed}
    >
      <SearchForm
        formLabel="Search memory"
        label="Words in the memory"
        data-dialog-focus=""
        placeholder="Find a memory"
        submitLabel="Search"
        words={text}
        maxLength={500}
        onSearch={(words) => {
          setText(words);

          if (words.trim() === '') {
            setQuery('');
          }
        }}
        onSubmit={() => {
          if (isCurrent && found.isError) {
            void found.refetch();
          } else {
            setQuery(text.trim());
          }
        }}
      />
      {isCurrent && found.isPending ? <Loading>Searching…</Loading> : null}
      {isCurrent ? <ReadProblem read={found}>The search did not finish.</ReadProblem> : null}
      {isCurrent && !found.isPlaceholderData && matches?.length === 0 ? (
        <Empty isSearch>No other memory matches.</Empty>
      ) : null}
      {matches === undefined || matches.length === 0 ? null : (
        <List aria-label="Memories found" density="compact">
          {matches.map((item) => (
            <Row
              aria-label={item.words}
              end={
                <Pressable
                  label="Link this memory"
                  size="small"
                  kind="plain"
                  disabled={
                    change.isOff ||
                    !isCurrent ||
                    found.data === undefined ||
                    found.isPlaceholderData
                  }
                  onClick={() => {
                    change.send({ momentID: props.moment.momentID, itemID: item.subject });
                  }}
                />
              }
              key={item.subject.id}
              title={item.words}
            />
          ))}
        </List>
      )}
    </Dialog>
  );
}
