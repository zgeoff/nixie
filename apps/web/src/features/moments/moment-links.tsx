import type { OutputOf } from '@heynixie/contract';
import { useQueries, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { describeCallError } from '../../system/errors/describe-call-error.ts';
import { useWebModules } from '../../system/modules/use-web-modules.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { MEMORY_SUBJECT_TYPE } from './constants.ts';
import type { MomentPartProps } from './types.ts';
import { useMomentChange } from './use-moment-change.ts';

// The memories that the moment explains. An app without memory, or a session that may not read it, has
// none to show.
export function MomentLinks(props: MomentPartProps): ReactNode {
  const modules = useWebModules();
  const hasMemory = modules.some((module) => module.needs?.includes('memory.recall') === true);

  return hasMemory ? <LinkedMemories moment={props.moment} /> : null;
}

// The most that memory looks up by ID in one read.
const RECALLED_AT_ONCE = 100;

function LinkedMemories(props: MomentPartProps): ReactNode {
  const nixie = useNixieClient();
  const moment = props.moment;
  const [isPicking, setPicking] = useState(false);
  const change = useMomentChange('moments.unlink', moment);

  const itemIDs = moment.items
    .filter((item) => item.type === MEMORY_SUBJECT_TYPE)
    .map((item) => item.id);

  const batchCount = Math.ceil(itemIDs.length / RECALLED_AT_ONCE);

  const linked = useQueries({
    queries: Array.from({ length: batchCount }, (_, batch) =>
      buildOperationQuery(nixie, 'memory.recall', {
        itemIDs: itemIDs.slice(batch * RECALLED_AT_ONCE, (batch + 1) * RECALLED_AT_ONCE),
        includeRetired: true,
      }),
    ),
    combine: (batches) => ({
      items: batches.flatMap((batch) => listRecalled(batch.data)),
      error: batches.find((batch) => batch.isError)?.error ?? null,
    }),
  });

  const items = linked.items;

  return (
    <section aria-label="Linked memories" className={pageStyles.stack}>
      <h2 className={pageStyles.subheading}>Linked memories</h2>
      {itemIDs.length === 0 ? (
        <p className={pageStyles.muted}>No memory links to this moment.</p>
      ) : null}
      {linked.error === null ? null : (
        <p role="alert">The memories did not load. {describeCallError(linked.error)}</p>
      )}
      {items.length === 0 ? null : (
        <ul className={pageStyles.list}>
          {items.map((item) => (
            <li aria-label={item.shortID} className={pageStyles.row} key={item.itemID}>
              <Link className={pageStyles.link} search={{ item: item.itemID }} to="/memory">
                {item.shortID}
              </Link>
              <span>{item.text}</span>
              <div className={pageStyles.actions}>
                <button
                  className={pageStyles.button}
                  disabled={change.isOff}
                  onClick={() => {
                    change.send({
                      momentID: moment.momentID,
                      itemID: { type: MEMORY_SUBJECT_TYPE, id: item.itemID },
                    });
                  }}
                  type="button"
                >
                  Remove the link
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {change.failure === null ? null : <p role="alert">{change.failure}</p>}
      <PressWait press={change.press} />
      {isPicking ? (
        <MemoryPicker
          linkedIDs={itemIDs}
          moment={moment}
          onClosed={() => {
            setPicking(false);
          }}
        />
      ) : (
        <button
          className={pageStyles.button}
          onClick={() => {
            setPicking(true);
          }}
          type="button"
        >
          Link a memory
        </button>
      )}
    </section>
  );
}

type Recall = OutputOf<'memory.recall'>;

type RecalledItem = Extract<Recall, { kind: 'recalled' }>['items'][number];

// A recall by ID or by words answers with items, and never with a topic.
function listRecalled(recall: Recall | undefined): readonly RecalledItem[] {
  return recall?.kind === 'recalled' ? recall.items : [];
}

interface MemoryPickerProps extends MomentPartProps {
  readonly linkedIDs: readonly string[];
  readonly onClosed: () => void;
}

const foundMemories = 10;

function MemoryPicker(props: MemoryPickerProps): ReactNode {
  const nixie = useNixieClient();
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');

  const found = useQuery({
    ...buildOperationQuery(nixie, 'memory.recall', { query, limit: foundMemories }),
    enabled: query !== '',
  });

  return (
    <div className={pageStyles.stack}>
      <form
        aria-label="Search memory"
        className={pageStyles.form}
        onSubmit={(event) => {
          event.preventDefault();

          setQuery(text.trim());
        }}
        role="search"
      >
        <input
          aria-label="Words in the memory"
          onChange={(event) => {
            setText(event.target.value);
          }}
          value={text}
        />
        <button className={pageStyles.button} type="submit">
          Search
        </button>
        <button className={pageStyles.button} onClick={props.onClosed} type="button">
          Close
        </button>
      </form>
      {query !== '' && found.isPending ? <p className={pageStyles.muted}>Searching…</p> : null}
      {found.isError ? (
        <p role="alert">The search did not finish. {describeCallError(found.error)}</p>
      ) : null}
      {found.data === undefined ? null : (
        <FoundMemories
          items={listRecalled(found.data).filter((item) => !props.linkedIDs.includes(item.itemID))}
          moment={props.moment}
          onLinked={props.onClosed}
        />
      )}
    </div>
  );
}

interface FoundMemoriesProps extends MomentPartProps {
  readonly items: readonly RecalledItem[];
  readonly onLinked: () => void;
}

function FoundMemories(props: FoundMemoriesProps): ReactNode {
  const moment = props.moment;
  const change = useMomentChange('moments.link', moment, props.onLinked);

  return (
    <>
      {props.items.length === 0 ? (
        <p className={pageStyles.muted}>No other memory matches.</p>
      ) : (
        <ul aria-label="Memories found" className={pageStyles.list}>
          {props.items.map((item) => (
            <li aria-label={item.shortID} className={pageStyles.row} key={item.itemID}>
              <span>{item.text}</span>
              <div className={pageStyles.actions}>
                <button
                  className={pageStyles.button}
                  disabled={change.isOff}
                  onClick={() => {
                    change.send({
                      momentID: moment.momentID,
                      itemID: { type: MEMORY_SUBJECT_TYPE, id: item.itemID },
                    });
                  }}
                  type="button"
                >
                  Link this memory
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {change.failure === null ? null : <p role="alert">{change.failure}</p>}
      <PressWait press={change.press} />
    </>
  );
}
