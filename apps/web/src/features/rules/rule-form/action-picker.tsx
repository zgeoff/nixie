import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../../styled-system/css';
import { Pressable } from '../../../system/design/pressable/pressable.tsx';
import { SearchField } from '../../../system/design/search-field/search-field.tsx';
import { describeRequestError } from '../../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../../system/shell/page-styles.ts';
import { parseLines } from './parse-lines.ts';
import { useRuleActions } from './use-rule-actions.ts';

interface ActionPickerProps {
  readonly effects: string;
  readonly onChange: (effects: string) => void;
}

export function ActionPicker(props: ActionPickerProps): ReactNode {
  const [isOpen, setOpen] = useState(false);

  return (
    <div className={pageStyles.stack}>
      <div>
        <Pressable
          label={isOpen ? 'Close action list' : 'Find an action'}
          icon={isOpen ? 'close' : 'search'}
          aria-expanded={isOpen}
          kind="plain"
          size="small"
          onClick={() => {
            setOpen(!isOpen);
          }}
        />
      </div>
      {isOpen ? <ActionList {...props} /> : null}
    </div>
  );
}

const PAGE_SIZE = 8;

function ActionList(props: ActionPickerProps): ReactNode {
  const listed = useRuleActions();
  const [search, setSearch] = useState('');
  const [shown, setShown] = useState(PAGE_SIZE);
  const query = search.trim().toLowerCase();
  const chosen = parseLines(props.effects);

  const matches = listed.current?.filter((action) =>
    [action.effect, ...action.operations].some((text) => text.toLowerCase().includes(query)),
  );

  return (
    <div className={pageStyles.stack}>
      <p className={pageStyles.muted}>
        Search by effect or operation. When you add an effect, your rule can match any operation
        that uses it.
      </p>
      <SearchField
        label="Search operations and effects"
        words={search}
        onSearch={(next) => {
          setSearch(next);
          setShown(PAGE_SIZE);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
          }
        }}
      />
      {listed.isLoading ? <p role="status">Loading actions…</p> : null}
      {listed.error === null ? null : (
        <div role="alert" className={pageStyles.actions}>
          <p>
            Actions did not load. {describeRequestError(listed.error)} You can still enter effects
            manually.
          </p>
          <button
            className={pageStyles.button}
            type="button"
            onClick={() => {
              void listed.refetch();
            }}
          >
            Retry actions
          </button>
        </div>
      )}
      {matches?.length === 0 ? (
        <p role="status">No effects found. You can still enter a pattern in Actions.</p>
      ) : null}
      {matches !== undefined && matches.length > 0 ? (
        <ul
          key={query}
          aria-label="Available effects"
          className={css({
            listStyleType: 'none',
            maxHeight: 'min(45dvh, 24rem)',
            overflowY: 'auto',
            backgroundColor: 'bg.slip',
            borderRadius: 'panelField',
            paddingInline: '16px',
            overflowWrap: 'anywhere',
          })}
        >
          {matches.slice(0, shown).map((item) => (
            <li key={item.effect} className={pageStyles.row}>
              <div className={pageStyles.rowHeader}>
                <button
                  type="button"
                  className={pageStyles.button}
                  disabled={chosen.includes(item.effect)}
                  onClick={() => {
                    props.onChange([...chosen, item.effect].join('\n'));
                  }}
                >
                  {chosen.includes(item.effect) ? 'Added' : 'Add'} {item.effect}
                </button>
                <p className={pageStyles.muted}>
                  {item.operations.length === 0
                    ? 'Background work'
                    : `Used by ${new Intl.ListFormat('en').format(item.operations)}`}
                </p>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      {matches !== undefined && matches.length > shown ? (
        <div className={pageStyles.actions}>
          <Pressable
            size="small"
            label="Show more actions"
            kind="plain"
            onClick={() => {
              setShown(shown + PAGE_SIZE);
            }}
          />
          <span className={pageStyles.muted} role="status">
            Showing {shown} of {matches.length}
          </span>
        </div>
      ) : null}
    </div>
  );
}
