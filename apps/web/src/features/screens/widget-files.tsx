import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';

export interface WidgetFilesProps {
  readonly widgetID: string;
  readonly revision: number;
}

// The files of one revision, each opening to its text.
export function WidgetFiles(props: WidgetFilesProps): ReactNode {
  const nixie = useNixieClient();

  const read = useQuery(
    buildOperationQuery(nixie, 'screens.read-widget', {
      widgetID: props.widgetID,
      revision: props.revision,
    }),
  );

  if (read.isPending) {
    return <p className={pageStyles.muted}>Loading the files…</p>;
  }

  if (read.isError) {
    return <p role="alert">The files did not load. {describeRequestError(read.error)}</p>;
  }

  const files = read.data.kind === 'files' ? read.data.files : [];

  return (
    <ul aria-label="Files" className={pageStyles.list}>
      {files.map((file) => (
        <li key={file.path}>
          {isText(file.mediaType) ? (
            <WidgetFile path={file.path} revision={props.revision} widgetID={props.widgetID} />
          ) : (
            <span>
              {file.path}{' '}
              <span className={pageStyles.muted}>
                {file.mediaType}, {file.bytes} bytes
              </span>
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

function isText(mediaType: string): boolean {
  return /^text\/|[/+](?:json|javascript|xml)\b/u.test(mediaType);
}

interface WidgetFileProps extends WidgetFilesProps {
  readonly path: string;
}

function WidgetFile(props: WidgetFileProps): ReactNode {
  const [isOpen, setOpen] = useState(false);

  return (
    <>
      <button
        aria-expanded={isOpen}
        className={pageStyles.button}
        onClick={() => {
          setOpen(!isOpen);
        }}
        type="button"
      >
        {props.path}
      </button>
      {isOpen ? (
        <WidgetText path={props.path} revision={props.revision} widgetID={props.widgetID} />
      ) : null}
    </>
  );
}

const code = css({
  borderColor: 'borderStrong',
  borderWidth: '1px',
  fontFamily: 'mono',
  fontSize: 'sm',
  maxHeight: '20rem',
  overflow: 'auto',
  overflowWrap: 'anywhere',
  padding: '2',
  whiteSpace: 'pre-wrap',
});

function WidgetText(props: WidgetFileProps): ReactNode {
  const nixie = useNixieClient();

  const read = useQuery(
    buildOperationQuery(nixie, 'screens.read-widget', {
      widgetID: props.widgetID,
      revision: props.revision,
      path: props.path,
    }),
  );

  if (read.isPending) {
    return <p className={pageStyles.muted}>Loading the text…</p>;
  }

  if (read.isError) {
    return <p role="alert">The text did not load. {describeRequestError(read.error)}</p>;
  }

  const file = read.data.kind === 'file' ? read.data : null;

  return (
    <pre aria-label={`Text of ${props.path}`} className={code}>
      {file?.text ?? file?.copiedText ?? 'This file is no text.'}
    </pre>
  );
}
