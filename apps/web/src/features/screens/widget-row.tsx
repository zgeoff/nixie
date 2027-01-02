import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { SegmentedControl } from '../../system/design/segmented-control/segmented-control.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { SourceCode } from '../../system/text/source-code.tsx';
import { formatPlacements } from './format-placements.ts';
import type { ListedScreen, ListedWidget } from './types.ts';
import { WidgetFiles } from './widget-files.tsx';
import { WidgetForget } from './widget-forget.tsx';
import { WidgetPreview } from './widget-preview.tsx';

export interface WidgetRowProps {
  readonly widget: ListedWidget;
  readonly screens: readonly ListedScreen[];
}

const inputsStyle = css({
  backgroundColor: 'bg.slip',
  maxHeight: '14rem',
  overflow: 'auto',
  marginTop: '2',
  borderRadius: 'block',
  padding: '3',
  maxWidth: 'full',
  fontFamily: 'mono',
  fontSize: 'sm',
  overflowWrap: 'anywhere',
  whiteSpace: 'pre-wrap',
});

// The chosen revision supplies both the source files and the preview.
export function WidgetRow(props: WidgetRowProps): ReactNode {
  const widget = props.widget;
  const [isOpen, setOpen] = useState(false);

  const isDraftNewer =
    widget.publishedRevision !== null && widget.publishedRevision < widget.revision;

  const [isDraftShown, setDraftShown] = useState(false);

  const revision =
    isDraftShown || widget.publishedRevision === null ? widget.revision : widget.publishedRevision;

  return (
    <li
      className={css({
        borderTopWidth: '1px',
        borderColor: 'border.hairline',
        minWidth: '0',
        overflowWrap: 'anywhere',
      })}
    >
      <button
        aria-label={widget.name}
        aria-describedby={widget.widgetID}
        aria-expanded={isOpen}
        className={css({
          display: 'flex',
          alignItems: 'center',
          width: 'full',
          gap: '3',
          textStyle: 'panelTitle',
          textAlign: 'start',
          minHeight: '56px',
          paddingBlock: '2',
          _hover: { '& > span:first-child': { textDecoration: 'underline' } },
        })}
        onClick={() => {
          setOpen(!isOpen);
        }}
        type="button"
      >
        <span
          className={css({
            display: 'flex',
            flex: '1',
            minWidth: '0',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            columnGap: '3',
          })}
        >
          <span>{widget.name}</span>
          <span id={widget.widgetID} className={pageStyles.muted}>
            {formatState(widget)}
          </span>
        </span>
        <span
          aria-hidden="true"
          className={css({
            width: '28px',
            height: '25px',
            flexShrink: '0',
            display: 'grid',
            placeItems: 'center',
            borderRadius: '8px',
            backgroundColor: 'bg.raised',
            borderColor: 'border.press',
            borderWidth: '1px',
            boxShadow: '0 2px 0 {colors.lip.plain}',
            '[aria-expanded=true] > &': {
              backgroundColor: 'bright.sky',
              color: 'text.onBright',
              boxShadow: '0 2px 0 {colors.lip.sky}',
            },
          })}
        >
          {isOpen ? '−' : '+'}
        </span>
      </button>
      {isOpen ? (
        <div
          className={css({
            display: 'grid',
            gap: '3',
            gridTemplateColumns: 'minmax(0,1fr)',
            paddingBottom: '5',
          })}
        >
          {widget.description === null ? null : <p>{widget.description}</p>}
          {isDraftNewer || widget.isRetired ? (
            <div className={pageStyles.rowHeader}>
              {isDraftNewer ? (
                <h3 className={css({ textStyle: 'panelTitle' })}>Revision {revision}</h3>
              ) : null}
              {isDraftNewer ? (
                <SegmentedControl
                  label="Widget revision"
                  options={[
                    { label: 'Published', value: false },
                    { label: 'Draft', value: true },
                  ]}
                  value={isDraftShown}
                  onChange={setDraftShown}
                />
              ) : null}
              {widget.isRetired ? <WidgetForget widget={widget} /> : null}
            </div>
          ) : null}
          <div
            className={css({
              display: 'grid',
              alignItems: 'start',
              gridTemplateColumns: { base: 'minmax(0,1fr)', lg: 'minmax(0,1.2fr) minmax(0,1fr)' },
              gap: '4',
            })}
          >
            <WidgetPreview revision={revision} widget={widget} />
            <div className={pageStyles.stack}>
              <h3 className={css({ textStyle: 'panelTitle' })}>Instances</h3>
              {widget.instances.length === 0 ? <p className={pageStyles.muted}>None yet.</p> : null}
              <ul className={pageStyles.stack}>
                {widget.instances.map((instance) => (
                  <li key={instance.instanceID}>
                    <strong>{instance.name}</strong>{' '}
                    <span className={pageStyles.muted}>
                      {instance.isRetired
                        ? 'Retired'
                        : formatPlacements(instance.placements, props.screens)}
                    </span>
                    <pre aria-label={`Inputs of ${instance.name}`} className={inputsStyle}>
                      <SourceCode text={JSON.stringify(instance.inputs, null, 2)} language="json" />
                    </pre>
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <h3 className={css({ textStyle: 'panelTitle' })}>Files</h3>
          <WidgetFiles key={revision} revision={revision} widgetID={widget.widgetID} />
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
