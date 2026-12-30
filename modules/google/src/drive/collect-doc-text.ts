import { isRecord } from '@zgeoff/std';

export function collectDocText(tabs: readonly unknown[]): readonly string[] {
  return tabs.flatMap((tab) => {
    if (!isRecord(tab) || !isRecord(tab['documentTab'])) {
      return [];
    }

    const doc = tab['documentTab'];

    const extras = [doc['headers'], doc['footers'], doc['footnotes']].flatMap((byID) =>
      isRecord(byID) ? Object.values(byID) : [],
    );

    const childTabs = tab['childTabs'];

    return [
      ...[doc['body'], ...extras].flatMap((part) => collectPart(part)),
      ...(Array.isArray(childTabs) ? collectDocText(childTabs) : []),
    ];
  });
}

function collectPart(part: unknown): string[] {
  return isRecord(part) && Array.isArray(part['content']) ? collectSegments(part['content']) : [];
}

function collectSegments(content: readonly unknown[]): string[] {
  const segments: string[] = [];
  let text = '';

  const endSegment = () => {
    if (text !== '') {
      segments.push(text);

      text = '';
    }
  };

  for (const element of content) {
    if (!isRecord(element)) {
      continue;
    }

    const paragraph = element['paragraph'];

    if (isRecord(paragraph) && Array.isArray(paragraph['elements'])) {
      for (const part of paragraph['elements']) {
        const run = isRecord(part) ? part['textRun'] : undefined;

        if (isRecord(run) && typeof run['content'] === 'string') {
          text += run['content'];
        } else {
          endSegment();
        }
      }

      continue;
    }

    endSegment();

    segments.push(
      ...collectTableText(element['table']),
      ...collectPart(element['tableOfContents']),
    );
  }

  endSegment();

  return segments;
}

function collectTableText(table: unknown): string[] {
  if (!isRecord(table) || !Array.isArray(table['tableRows'])) {
    return [];
  }

  return table['tableRows'].flatMap((row: unknown) =>
    isRecord(row) && Array.isArray(row['tableCells'])
      ? row['tableCells'].flatMap((cell: unknown) => collectPart(cell))
      : [],
  );
}
