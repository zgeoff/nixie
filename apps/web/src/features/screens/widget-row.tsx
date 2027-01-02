import {
  CodeBlock,
  Empty,
  FieldGrid,
  Inline,
  List,
  ListHeading,
  Row,
  RowToggle,
  SegmentedControl,
  Stack,
} from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { useState } from 'react';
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

// What is inside mounts on opening, so a closed widget reads nothing and drops its preview.
export function WidgetRow(props: WidgetRowProps): ReactNode {
  const widget = props.widget;
  const [isOpen, setOpen] = useState(false);

  return (
    <Row
      facts={formatState(widget)}
      linkArea="row"
      title={
        <RowToggle isOpen={isOpen} onToggle={setOpen}>
          {widget.name}
        </RowToggle>
      }
    >
      {isOpen ? <OpenWidget screens={props.screens} widget={widget} /> : null}
    </Row>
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

// The chosen revision supplies both the source files and the preview.
function OpenWidget(props: WidgetRowProps): ReactNode {
  const widget = props.widget;

  const isDraftNewer =
    widget.publishedRevision !== null && widget.publishedRevision < widget.revision;

  const [isDraftShown, setDraftShown] = useState(false);

  const revision =
    isDraftShown || widget.publishedRevision === null ? widget.revision : widget.publishedRevision;

  return (
    <Stack>
      {widget.description === null ? null : <p>{widget.description}</p>}
      {isDraftNewer || widget.isRetired ? (
        <Inline>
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
        </Inline>
      ) : null}
      <FieldGrid>
        <WidgetPreview revision={revision} widget={widget} />
        <Stack gap="tight">
          <ListHeading level={3} size="group" title="Instances" />
          {widget.instances.length === 0 ? <Empty>None yet.</Empty> : null}
          <List aria-label="Instances" density="compact">
            {widget.instances.map((instance) => (
              <Row
                facts={
                  instance.isRetired
                    ? 'Retired'
                    : formatPlacements(instance.placements, props.screens)
                }
                key={instance.instanceID}
                title={instance.name}
              >
                <CodeBlock label={`Inputs of ${instance.name}`}>
                  <SourceCode text={JSON.stringify(instance.inputs, null, 2)} language="json" />
                </CodeBlock>
              </Row>
            ))}
          </List>
        </Stack>
      </FieldGrid>
      <Stack gap="tight">
        <ListHeading detail={`Revision ${String(revision)}`} level={3} size="group" title="Files" />
        <WidgetFiles key={revision} revision={revision} widgetID={widget.widgetID} />
      </Stack>
    </Stack>
  );
}
