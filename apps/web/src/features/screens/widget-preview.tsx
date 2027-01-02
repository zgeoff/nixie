import { useMutation, useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import type { OpenPress } from '../../system/act/open-presses.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runForValue } from '../../system/act/run-for-value.ts';
import { usePress } from '../../system/act/use-press.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { formatOutsideText } from '../../system/text/format-outside-text.ts';
import { useBlobURL } from '../../system/utils/use-blob-url.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { readAreaSize } from './read-area-size.ts';
import type { ListedWidget } from './types.ts';

interface WidgetPreviewProps {
  readonly widget: ListedWidget;
  readonly revision: number;
}

export function WidgetPreview(props: WidgetPreviewProps): ReactNode {
  const widget = props.widget;

  const [selection, setSelection] = useState(
    widget.instances.find((instance) => !instance.isRetired)?.instanceID ?? '',
  );

  const selected = widget.instances.find((instance) => instance.instanceID === selection);

  return (
    <div
      className={css({
        display: 'grid',
        gap: '2',
        minWidth: '0',
        alignContent: 'start',
        gridTemplateColumns: 'minmax(0,1fr)',
      })}
    >
      {widget.instances.length === 0 ? null : (
        <label className={pageStyles.field}>
          Preview inputs
          <select
            value={selected?.instanceID ?? ''}
            onChange={(event) => {
              setSelection(event.target.value);
            }}
          >
            <option value="">No inputs</option>
            {widget.instances.map((instance) => (
              <option key={instance.instanceID} value={instance.instanceID}>
                {instance.name}
                {instance.isRetired ? ' (retired)' : ''}
              </option>
            ))}
          </select>
        </label>
      )}
      <DrawWidget
        key={JSON.stringify([props.revision, selected?.instanceID, selected?.inputs])}
        widget={widget}
        revision={props.revision}
        instanceID={selected?.instanceID}
      />
    </div>
  );
}

interface DrawWidgetProps extends WidgetPreviewProps {
  readonly instanceID: string | undefined;
}

// Each new preview saves a file. Only a deliberate press should start one.
function DrawWidget(props: DrawWidgetProps): ReactNode {
  const [presses] = useState(() => new Map<string, OpenPress>());
  const press = usePress('screens.preview-widget', props.widget.widgetID, presses);

  const draw = useMutation({
    gcTime: 0,
    mutationFn: () =>
      runForValue(press, {
        ...(props.instanceID === undefined
          ? { widgetID: props.widget.widgetID }
          : { instanceID: props.instanceID }),
        revision: props.revision,
        theme: readAreaSize(null).theme,
      }),
  });

  const result = draw.data;
  const file = result?.picture;

  return (
    <>
      <p className={pageStyles.muted}>
        Each preview saves a private PNG with this widget. No live data.
      </p>
      <div>
        <Pressable
          kind="sky"
          size="small"
          label={file === null || file === undefined ? 'Preview' : 'Redraw'}
          disabled={draw.isPending}
          onClick={() => {
            draw.mutate();
          }}
        />
      </div>
      {draw.isPending ? <p role="status">Drawing revision {props.revision}…</p> : null}
      <PressWait press={press} />
      {draw.isError ? (
        <p role="alert">{describePressError('Couldn’t draw the widget.', draw.error)}</p>
      ) : null}
      {result?.picture === null ? (
        <p role="status">{formatOutsideText(result.reason ?? 'No picture was returned.')}</p>
      ) : null}
      {file === null || file === undefined ? null : (
        <PreviewPicture key={file} fileID={file} name={props.widget.name} />
      )}
      {result?.errors.map((error, index) => (
        <p key={index} role="alert">
          {formatOutsideText(error.message)}
        </p>
      ))}
    </>
  );
}

interface PreviewPictureProps {
  readonly fileID: string;
  readonly name: string;
}

function PreviewPicture(props: PreviewPictureProps): ReactNode {
  const nixie = useNixieClient();

  const query = useQuery({
    queryKey: ['file', props.fileID],
    queryFn: () => nixie.client.openFile(props.fileID),
    gcTime: 0,
    staleTime: Infinity,
    retry: false,
  });

  const [broken, setBroken] = useState<string | null>(null);
  const file = query.data?.kind === 'opened' ? query.data.file : undefined;
  const url = useBlobURL(file);

  if (
    query.isError ||
    (query.data !== undefined && file === undefined) ||
    (url !== null && broken === url)
  ) {
    return (
      <div className={pageStyles.stack}>
        <p role="alert">Couldn’t open the saved preview.</p>
        <div>
          <Pressable
            kind="plain"
            size="small"
            disabled={query.isFetching}
            label="Retry picture"
            onClick={() => {
              void query.refetch();
              setBroken(null);
            }}
          />
        </div>
      </div>
    );
  }

  return url === null ? (
    <p role="status">Opening the picture…</p>
  ) : (
    <img
      className={css({
        display: 'block',
        width: 'full',
        borderRadius: 'block',
        borderWidth: '1px',
        borderColor: 'border.hairline',
      })}
      src={url}
      alt={`Preview of ${props.name}`}
      onError={() => {
        setBroken(url);
      }}
    />
  );
}
