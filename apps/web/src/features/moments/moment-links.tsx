import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { buildSearchOptions } from '../../system/act/build-search-options.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runRead } from '../../system/act/run-read.ts';
import { ConfirmationDialog } from '../../system/design/confirmation-dialog/confirmation-dialog.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { SearchForm } from '../../system/design/search-field/search-form.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { useWebModules } from '../../system/modules/use-web-modules.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import type { LinkedMemory, MomentPartProps } from './types.ts';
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
  const change = useMomentChange('moments.unlink', moment);

  // one that this session may not open has no ID, and the user's session opens them all
  const items = moment.items.flatMap((item) =>
    item.subject.type === memory.type && 'id' in item.subject
      ? [{ ...item, subject: item.subject }]
      : [],
  );

  return (
    <section aria-label="Linked memories" className={pageStyles.stack}>
      <div className={pageStyles.rowHeader}>
        <h2 className={pageStyles.subheading}>Linked memories</h2>
        <Pressable
          label="Link a memory"
          kind="plain"
          size="small"
          onClick={() => {
            setPicking(true);
          }}
        />
      </div>
      {items.length === 0 ? (
        <p className={pageStyles.muted}>No memory links to this moment.</p>
      ) : (
        <ul className={pageStyles.list}>
          {items.map((item) => (
            <li
              aria-label={item.shortID ?? item.subject.id}
              className={pageStyles.row}
              key={item.subject.id}
            >
              <div className={pageStyles.actions}>
                <Link
                  className={pageStyles.sectionLink}
                  search={{ item: item.subject.id }}
                  to={memory.to}
                >
                  {item.shortID ?? item.subject.id}
                </Link>
              </div>
              {item.words === null ? (
                <span className={pageStyles.muted}>nixie cannot read this memory.</span>
              ) : (
                <span>{item.words}</span>
              )}
              <div className={pageStyles.actions}>
                <Pressable
                  label="Remove the link"
                  size="small"
                  kind="plain"
                  disabled={change.isOff}
                  onClick={() => {
                    change.send({ momentID: props.moment.momentID, itemID: item.subject });
                  }}
                  type="button"
                />
              </div>
            </li>
          ))}
        </ul>
      )}
      {change.failure === null ? null : <p role="alert">{change.failure}</p>}
      <PressWait press={change.press} />
      {isPicking ? (
        <MemoryPicker
          linkedIDs={items.map((item) => item.subject.id)}
          moment={moment}
          onClosed={() => {
            setPicking(false);
          }}
        />
      ) : null}
    </section>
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

  const found = useQuery({
    ...buildOperationQuery(nixie, 'moments.find-items', { query }),
    queryFn: (context) =>
      runRead(nixie, 'moments.find-items', { query }, { signal: context.signal }),
    enabled: isCurrent,
    ...buildSearchOptions(props.moment.momentID),
  });

  const matches =
    text.trim() !== '' && !found.isError
      ? found.data?.items.filter((item) => !props.linkedIDs.includes(item.subject.id))
      : undefined;

  return (
    <ConfirmationDialog
      heading="Link a memory"
      size="form"
      onDismiss={change.isPending ? null : props.onClosed}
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
      {isCurrent && found.isPending ? <p className={pageStyles.muted}>Searching…</p> : null}
      {isCurrent && found.isError ? (
        <p role="alert">
          The search did not finish. {describeRequestError(found.error)}{' '}
          <Pressable
            label="Try again"
            kind="plain"
            size="small"
            onClick={() => {
              void found.refetch();
            }}
          />
        </p>
      ) : null}
      {isCurrent && !found.isPlaceholderData && matches?.length === 0 ? (
        <p className={pageStyles.muted}>No other memory matches.</p>
      ) : null}
      {matches === undefined || matches.length === 0 ? null : (
        <ul aria-label="Memories found" className={pageStyles.list}>
          {matches.map((item) => (
            <li aria-label={item.words} className={pageStyles.row} key={item.subject.id}>
              <span>{item.words}</span>
              <div className={pageStyles.actions}>
                <Pressable
                  label="Link this memory"
                  size="small"
                  kind="plain"
                  disabled={change.isOff || !isCurrent || found.isPlaceholderData}
                  onClick={() => {
                    change.send({ momentID: props.moment.momentID, itemID: item.subject });
                  }}
                  type="button"
                />
              </div>
            </li>
          ))}
        </ul>
      )}
      {change.failure === null ? null : <p role="alert">{change.failure}</p>}
      <PressWait press={change.press} />
      <div className={pageStyles.actions}>
        <Pressable
          label="Close"
          kind="plain"
          size="small"
          onClick={props.onClosed}
          disabled={change.isPending}
          type="button"
        />
      </div>
    </ConfirmationDialog>
  );
}
