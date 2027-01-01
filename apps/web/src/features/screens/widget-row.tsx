import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { formatPlacements } from './format-placements.ts';
import type { ListedScreen, ListedWidget } from './types.ts';
import { WidgetFiles } from './widget-files.tsx';
import { WidgetForget } from './widget-forget.tsx';

export interface WidgetRowProps {
  readonly widget: ListedWidget;
  readonly screens: readonly ListedScreen[];
}

const inputsStyle = css({
  backgroundColor: 'surface',
  borderRadius: 'block',
  padding: '3',
  maxWidth: 'full',
  fontFamily: 'mono',
  fontSize: 'sm',
  overflowWrap: 'anywhere',
  whiteSpace: 'pre-wrap',
});

// One widget. It opens to its instances with their inputs, and to its files as plain text.
export function WidgetRow(props: WidgetRowProps): ReactNode {
  const widget = props.widget;
  const [isOpen, setOpen] = useState(false);

  const isDraftNewer =
    widget.publishedRevision !== null && widget.publishedRevision < widget.revision;

  const [isDraftShown, setDraftShown] = useState(false);

  const revision =
    isDraftShown || widget.publishedRevision === null ? widget.revision : widget.publishedRevision;

  return (
    <li className={pageStyles.row}>
      <button
        aria-expanded={isOpen}
        className={css({
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '2',
          textStyle: 'panelTitle',
          textAlign: 'start',
          minHeight: '44px',
          _hover: { color: 'link' },
        })}
        onClick={() => {
          setOpen(!isOpen);
        }}
        type="button"
      >
        {widget.name}
        <span aria-hidden="true" className={css({ color: 'text.muted', fontSize: 'xl' })}>
          {isOpen ? '−' : '+'}
        </span>
      </button>
      <span className={pageStyles.muted}>{formatState(widget)}</span>
      {isOpen ? (
        <div className={pageStyles.stack}>
          {widget.description === null ? null : <p>{widget.description}</p>}
          <h3>Instances</h3>
          {widget.instances.length === 0 ? <p className={pageStyles.muted}>None yet.</p> : null}
          <ul className={pageStyles.list}>
            {widget.instances.map((instance) => (
              <li key={instance.instanceID}>
                <strong>{instance.name}</strong>{' '}
                <span className={pageStyles.muted}>
                  {instance.isRetired
                    ? 'Retired'
                    : formatPlacements(instance.placements, props.screens)}
                </span>
                <pre aria-label={`Inputs of ${instance.name}`} className={inputsStyle}>
                  {JSON.stringify(instance.inputs, null, 2)}
                </pre>
              </li>
            ))}
          </ul>
          <h3>Files</h3>
          {isDraftNewer ? (
            <button
              className={pageStyles.button}
              onClick={() => {
                setDraftShown(!isDraftShown);
              }}
              type="button"
            >
              {isDraftShown ? 'Show the published files' : 'Show the draft files'}
            </button>
          ) : null}
          <WidgetFiles key={revision} revision={revision} widgetID={widget.widgetID} />
          {widget.isRetired ? <WidgetForget widget={widget} /> : null}
        </div>
      ) : null}
    </li>
  );
}

function formatState(widget: ListedWidget): string {
  if (widget.isRetired) {
    return 'Retired';
  }

  if (widget.publishedRevision === null) {
    return `Draft, revision ${String(widget.revision)}`;
  }

  return widget.publishedRevision === widget.revision
    ? `Published, revision ${String(widget.revision)}`
    : `Published revision ${String(widget.publishedRevision)}, with a newer draft ${String(widget.revision)}`;
}
