import {
  ErrorNote,
  Inline,
  ListHeading,
  Loading,
  Note,
  Notice,
  Pressable,
  ReadFailure,
  Select,
  Stack,
} from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import type { OpenPress } from '../../system/act/open-presses.ts';
import { PressError } from '../../system/act/press-error.tsx';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runForValue } from '../../system/act/run-for-value.ts';
import { usePress } from '../../system/act/use-press.ts';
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
    <Stack gap="tight">
      <ListHeading level={3} size="group" title="Preview" />
      {widget.instances.length === 0 ? null : (
        <Select
          label="Preview inputs"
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
        </Select>
      )}
      <DrawWidget
        key={JSON.stringify([props.revision, selected?.instanceID, selected?.inputs])}
        widget={widget}
        revision={props.revision}
        instanceID={selected?.instanceID}
      />
    </Stack>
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
      <Note>Each preview saves a private PNG with this widget. No live data.</Note>
      <Inline>
        <Pressable
          kind="sky"
          size="small"
          label={file === null || file === undefined ? 'Preview' : 'Redraw'}
          disabled={draw.isPending}
          onClick={() => {
            draw.mutate();
          }}
        />
      </Inline>
      {draw.isPending ? <Loading>{`Drawing revision ${String(props.revision)}…`}</Loading> : null}
      <PressWait press={press} />
      <PressError error={draw.error}>The widget was not drawn.</PressError>
      {result?.picture === null ? (
        <div role="status">
          <Notice tone="plain">
            {formatOutsideText(result.reason ?? 'No picture was returned.')}
          </Notice>
        </div>
      ) : null}
      {file === null || file === undefined ? null : (
        <PreviewPicture key={file} fileID={file} name={props.widget.name} />
      )}
      {result?.errors.map((error, index) => (
        <ErrorNote key={index}>{formatOutsideText(error.message)}</ErrorNote>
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
      <ReadFailure
        isRetrying={query.isFetching}
        onRetry={() => {
          void query.refetch();
          setBroken(null);
        }}
      >
        The saved preview did not open.
      </ReadFailure>
    );
  }

  return url === null ? (
    <Loading>Opening the picture…</Loading>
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
