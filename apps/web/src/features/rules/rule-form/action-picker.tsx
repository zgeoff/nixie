import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../../styled-system/css';
import { ConfirmationDialog } from '../../../system/design/confirmation-dialog/confirmation-dialog.tsx';
import { Pressable } from '../../../system/design/pressable/pressable.tsx';
import { SearchField } from '../../../system/design/search-field/search-field.tsx';
import { TickBox } from '../../../system/design/tick-box/tick-box.tsx';
import { describeRequestError } from '../../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../../system/shell/page-styles.ts';
import { formatActionGroup } from './format-action-group.ts';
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
          label="Find an action"
          aria-haspopup="dialog"
          icon="search"
          aria-expanded={isOpen}
          kind="plain"
          size="small"
          onClick={() => {
            setOpen(!isOpen);
          }}
        />
      </div>
      {isOpen ? (
        <ConfirmationDialog
          heading="Choose effects"
          size="form"
          onDismiss={() => {
            setOpen(false);
          }}
        >
          <ActionList {...props} />
          <div>
            <Pressable
              label="Close action list"
              kind="sky"
              size="small"
              onClick={() => {
                setOpen(false);
              }}
            />
          </div>
        </ConfirmationDialog>
      ) : null}
    </div>
  );
}

function ActionList(props: ActionPickerProps): ReactNode {
  const listed = useRuleActions();
  const [search, setSearch] = useState('');
  const query = search.trim().toLowerCase();
  const chosen = parseLines(props.effects);

  const matches = listed.current
    ?.toSorted((left, right) => left.effect.localeCompare(right.effect))
    .filter((action) =>
      [action.effect, ...action.operations].some((text) => text.toLowerCase().includes(query)),
    );

  return (
    <div className={pageStyles.stack}>
      <p className={pageStyles.muted}>
        Select individual effects. Each applies to all operations listed under it.
      </p>
      <SearchField
        data-dialog-focus=""
        label="Search operations and effects"
        words={search}
        onSearch={(next) => {
          setSearch(next);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && search !== '') {
            event.stopPropagation();
          }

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
          <Pressable
            label="Retry actions"
            kind="plain"
            size="small"
            type="button"
            onClick={() => {
              void listed.refetch();
            }}
          />
        </div>
      )}
      {matches?.length === 0 ? (
        <p role="status">No effects found. You can still enter a pattern in Actions.</p>
      ) : null}
      {matches === undefined || matches.length === 0 ? null : (
        <div
          className={css({
            maxHeight: 'min(45dvh,26rem)',
            overflowY: 'auto',
            padding: '2',
            overflowWrap: 'anywhere',
            backgroundColor: 'bg.slip',
            borderRadius: 'panelField',
          })}
        >
          {[...Map.groupBy(matches, (item) => formatActionGroup(item.effect))].map(
            ([group, items]) => (
              <fieldset key={group} className={css({ minWidth: '0', paddingBlock: '2' })}>
                <legend className={pageStyles.subheading}>{group}</legend>
                {items.map((item) => (
                  <label
                    key={item.effect}
                    className={css({
                      display: 'flex',
                      alignItems: 'center',
                      gap: '3',
                      minHeight: '11',
                      paddingBlock: '2',
                      cursor: 'pointer',
                      borderBottomWidth: '1px',
                      borderColor: 'border.hairline',
                    })}
                  >
                    <TickBox
                      label={item.effect}
                      isTicked={chosen.includes(item.effect)}
                      onTick={(checked) => {
                        const next = checked
                          ? [...chosen, item.effect]
                          : chosen.filter((effect) => effect !== item.effect);

                        props.onChange(next.join('\n'));
                      }}
                    />
                    <span className={css({ display: 'grid', minWidth: '0', gap: '1' })}>
                      <code>{item.effect}</code>
                      <span className={pageStyles.muted}>
                        {item.operations.length === 0
                          ? 'Background work'
                          : `Used by ${new Intl.ListFormat('en').format(item.operations)}`}
                      </span>
                    </span>
                  </label>
                ))}
              </fieldset>
            ),
          )}
        </div>
      )}
      <p className={pageStyles.muted}>
        {chosen.length === 0
          ? 'No patterns selected here. Check any advanced limits.'
          : `Selected patterns (${chosen.length})`}
      </p>
      {chosen.length === 0 ? null : (
        <div
          className={css({
            display: 'flex',
            gap: '2',
            flexWrap: 'wrap',
            maxHeight: '6rem',
            overflowY: 'auto',
          })}
        >
          {chosen.map((value, index) => (
            <code key={index}>{value}</code>
          ))}
        </div>
      )}
    </div>
  );
}
