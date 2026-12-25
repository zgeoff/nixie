import { MEMORY_SUBJECTS, PROVENANCES } from '../constants.ts';
import { QUOTES_LINE } from '../context/constants.ts';
import { formatPartHeading } from '../context/format-part-heading.ts';
import { toPlainMarks } from '../context/to-plain-marks.ts';
import { toQuoted } from '../context/to-quoted.ts';
import type { MemorySubject } from '../types.ts';
import type { MemoryIndex } from './build-index.ts';
import type { IndexTopic } from './index-topic-output.ts';
import { wrapEntries } from './wrap-entries.ts';

const OPENING_LINE = `Your memory index: every item that is not pinned. Each part has one row per topic, with its count and each item's ID and gist. ${QUOTES_LINE} Read an item in full with memory_recall and itemIDs. Open a folded topic, such as people/friends, with memory_recall and topic.`;
const ROW_INDENT = '  ';
const WIDEST_LABEL = 24;

export function renderIndex(index: MemoryIndex, ownerName: string): string {
  const labels = index.topics.map((topic) => formatLabel(topic));
  const width = Math.min(WIDEST_LABEL, Math.max(0, ...labels.map((label) => label.length)));
  const lines = [OPENING_LINE];

  for (const provenance of PROVENANCES) {
    const part = index.topics.filter((topic) => topic.provenance === provenance);

    if (part.length > 0) {
      lines.push(formatPartHeading(provenance, ownerName));
    }

    for (const subject of MEMORY_SUBJECTS) {
      const topics = part.filter((topic) => topic.subject === subject);

      if (topics.length > 0) {
        lines.push(formatHeading(subject, ownerName));
      }

      for (const topic of topics) {
        const first = `${ROW_INDENT}${formatLabel(topic).padEnd(width)}  `;

        lines.push(...wrapEntries(listContent(topic), first));
      }
    }
  }

  const leftOut = index.leftOut;

  if (leftOut.topics > 0) {
    lines.push(
      `and ${leftOut.topics} more ${leftOut.topics === 1 ? 'topic' : 'topics'} with ${leftOut.items} ${leftOut.items === 1 ? 'item' : 'items'}: list them with memory_recall and topics`,
    );
  }

  return lines.join('\n');
}

function formatLabel(topic: IndexTopic): string {
  const name = topic.topic === '' ? 'no topic' : toQuoted(toPlainMarks(topic.topic));

  return `${name} (${topic.count})`;
}

function formatHeading(subject: MemorySubject, ownerName: string): string {
  return {
    owner: `About ${ownerName}:`,
    shared: `Between you and ${ownerName}:`,
    self: 'About you:',
  }[subject];
}

function listContent(topic: IndexTopic): readonly string[] {
  const gists = topic.gists.map((held, index) => {
    const newest = topic.isFolded && index === 0 ? 'newest: ' : '';

    return `${newest}[${held.shortID}] ${toQuoted(toPlainMarks(held.gist))}`;
  });

  const subTopics = (topic.subTopics ?? []).map((sub, index) => {
    const label = index === 0 ? 'sub-topics: ' : '';

    return `${label}${toQuoted(toPlainMarks(sub.name))} ${sub.count}`;
  });

  return [...(topic.isFolded ? ['folded'] : []), ...gists, ...subTopics];
}
