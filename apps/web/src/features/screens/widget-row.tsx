import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { pageStyles } from '../../system/shell/page-styles.ts';
import type { ListedScreen, ListedWidget } from './types.ts';
import { WidgetFiles } from './widget-files.tsx';
import { WidgetForget } from './widget-forget.tsx';

export interface WidgetRowProps {
  readonly widget: ListedWidget;
  readonly screens: readonly ListedScreen[];
}

const inputsStyle = css({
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
        className={pageStyles.button}
        onClick={() => {
          setOpen(!isOpen);
        }}
        type="button"
      >
        {widget.name}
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
                  {instance.isRetired ? 'Retired' : formatPlaces(instance.screenIDs, props.screens)}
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

function formatPlaces(screenIDs: readonly string[], screens: readonly ListedScreen[]): string {
  const names = screenIDs.map(
    (screenID) => screens.find((screen) => screen.screenID === screenID)?.name ?? screenID,
  );

  return names.length === 0 ? 'On no screen' : `On ${new Intl.ListFormat('en').format(names)}`;
}
