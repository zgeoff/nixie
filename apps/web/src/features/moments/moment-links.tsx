import type { OutputOf } from '@heynixie/contract';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { useWebModules } from '../../system/modules/use-web-modules.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import type { LinkedMemory, MomentPartProps } from './types.ts';
import { useMomentChange } from './use-moment-change.ts';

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
      <h2 className={pageStyles.subheading}>Linked memories</h2>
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
              <Link className={pageStyles.link} search={{ item: item.subject.id }} to={memory.to}>
                {item.shortID ?? item.subject.id}
              </Link>
              {item.words === null ? (
                <span className={pageStyles.muted}>nixie cannot read this memory.</span>
              ) : (
                <span>{item.words}</span>
              )}
              <div className={pageStyles.actions}>
                <button
                  className={pageStyles.button}
                  disabled={change.isOff}
                  onClick={() => {
                    change.send({ momentID: moment.momentID, itemID: item.subject });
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
          linkedIDs={items.map((item) => item.subject.id)}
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

interface MemoryPickerProps extends MomentPartProps {
  readonly linkedIDs: readonly string[];
  readonly onClosed: () => void;
}

function MemoryPicker(props: MemoryPickerProps): ReactNode {
  const nixie = useNixieClient();
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');

  const found = useQuery({
    ...buildOperationQuery(nixie, 'moments.find-items', { query }),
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
          maxLength={500}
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
        <p role="alert">The search did not finish. {describeRequestError(found.error)}</p>
      ) : null}
      {found.data === undefined ? null : (
        <FoundMemories
          items={found.data.items.filter((item) => !props.linkedIDs.includes(item.subject.id))}
          moment={props.moment}
          onLinked={props.onClosed}
        />
      )}
    </div>
  );
}

interface FoundMemoriesProps extends MomentPartProps {
  readonly items: OutputOf<'moments.find-items'>['items'];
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
            <li aria-label={item.words} className={pageStyles.row} key={item.subject.id}>
              <span>{item.words}</span>
              <div className={pageStyles.actions}>
                <button
                  className={pageStyles.button}
                  disabled={change.isOff}
                  onClick={() => {
                    change.send({ momentID: moment.momentID, itemID: item.subject });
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
