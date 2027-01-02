import { CodeBlock, Empty, List, Loading, Row, RowToggle } from '@heynixie/design-system';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { ScriptText } from '../../system/text/script-text.tsx';
import { SourceCode } from '../../system/text/source-code.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';

export interface WidgetFilesProps {
  readonly widgetID: string;
  readonly revision: number;
}

// The files of one revision, each opening to its text.
export function WidgetFiles(props: WidgetFilesProps): ReactNode {
  const nixie = useNixieClient();

  const read = useQuery({
    ...buildOperationQuery(nixie, 'screens.read-widget', {
      widgetID: props.widgetID,
      revision: props.revision,
    }),
    meta: { hidesOldOnFailure: true },
  });

  const problem = <ReadProblem read={read}>The files did not load.</ReadProblem>;

  if (read.data === undefined) {
    return read.isError ? problem : <Loading>Loading the files…</Loading>;
  }

  const files = read.data.kind === 'files' ? read.data.files : [];

  if (files.length === 0) {
    return read.isError ? problem : <Empty>No files in this revision.</Empty>;
  }

  return (
    <>
      {problem}
      <List aria-label="Files" density="compact">
        {files.map((file) =>
          isText(file.mediaType) ? (
            <WidgetFile
              key={file.path}
              path={file.path}
              revision={props.revision}
              widgetID={props.widgetID}
            />
          ) : (
            <Row
              facts={`${file.mediaType}, ${String(file.bytes)} bytes`}
              key={file.path}
              title={file.path}
            />
          ),
        )}
      </List>
    </>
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
    <Row
      linkArea="row"
      title={
        <RowToggle isOpen={isOpen} onToggle={setOpen}>
          {props.path}
        </RowToggle>
      }
    >
      {isOpen ? <WidgetText {...props} /> : null}
    </Row>
  );
}

const languages = new Map<string, 'html' | 'css' | 'javascript' | 'json'>([
  ['html', 'html'],
  ['htm', 'html'],
  ['css', 'css'],
  ['js', 'javascript'],
  ['mjs', 'javascript'],
  ['cjs', 'javascript'],
  ['json', 'json'],
]);

function WidgetText(props: WidgetFileProps): ReactNode {
  const nixie = useNixieClient();

  const read = useQuery({
    ...buildOperationQuery(nixie, 'screens.read-widget', {
      widgetID: props.widgetID,
      revision: props.revision,
      path: props.path,
    }),
    meta: { hidesOldOnFailure: true },
  });

  const problem = <ReadProblem read={read}>The text did not load.</ReadProblem>;

  if (read.data === undefined) {
    return read.isError ? problem : <Loading>Loading the text…</Loading>;
  }

  const file = read.data.kind === 'file' ? read.data : null;
  const text = file?.text ?? file?.copiedText;

  if (text === null || text === undefined) {
    return read.isError ? problem : <Empty>This file has no readable text.</Empty>;
  }

  const label = `Text of ${props.path}`;
  const extension = props.path.split('.').at(-1)?.toLowerCase() ?? '';
  const language = languages.get(extension);

  return (
    <>
      {problem}
      {language === undefined ? (
        <CodeBlock label={label}>
          <SourceCode text={text} language={extension} />
        </CodeBlock>
      ) : (
        <ScriptText text={text} language={language} label={label} />
      )}
    </>
  );
}
