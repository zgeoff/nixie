import type { ReadTx, SubjectRef } from '@heynixie/kernel';
import { NOTE_SUBJECT_TYPE } from '../constants.ts';
import { readLinks } from '../reads/read-links.ts';
import type { LinkType, LinksTable, NotebookScope } from '../types.ts';
import { collectNeighbors } from './collect-neighbors.ts';

export interface WalkRequest {
  readonly startID: string;
  readonly hops: number;
  readonly types: readonly LinkType[] | undefined;
  readonly maxRecords: number;

  // a note that the walk leaves out, with its links
  readonly isHidden: (noteID: string) => boolean;
}

export interface WalkNode {
  readonly subject: SubjectRef;
  readonly hops: number;
}

export interface Walked {
  readonly nodes: readonly WalkNode[];
  readonly links: readonly LinksTable[];
  readonly gone: readonly SubjectRef[];
  readonly isCut: boolean;
}

// One hop at a time, visiting each record once and following links both ways.
export async function readWalk(tx: ReadTx<NotebookScope>, request: WalkRequest): Promise<Walked> {
  const all = await readLinks(tx);

  const links = all.filter(
    (link) =>
      !request.isHidden(link.from_id) &&
      !(link.to_type === NOTE_SUBJECT_TYPE && request.isHidden(link.to_id)),
  );

  const start: SubjectRef = { type: NOTE_SUBJECT_TYPE, id: request.startID };
  const nodes: WalkNode[] = [{ subject: start, hops: 0 }];

  const seen = new Set([toKey(start)]);
  const gone = new Map<string, SubjectRef>();
  const traversed = new Map<string, LinksTable>();

  let frontier: readonly SubjectRef[] = [start];
  let isCut = false;

  for (let hops = 1; hops <= request.hops && frontier.length > 0; hops += 1) {
    const next: SubjectRef[] = [];

    for (const neighbor of frontier.flatMap((from) =>
      collectNeighbors(links, from, request.types),
    )) {
      const key = toKey(neighbor.subject);

      if (!seen.has(key) && !gone.has(key)) {
        if ((await tx.readSubjectState(neighbor.subject)) !== 'present') {
          gone.set(key, neighbor.subject);
        } else if (nodes.length >= request.maxRecords) {
          isCut = true;
          continue;
        } else {
          seen.add(key);
          nodes.push({ subject: neighbor.subject, hops });
          next.push(neighbor.subject);
        }
      }

      traversed.set(neighbor.link.event_id, neighbor.link);
    }

    frontier = next;
  }

  return { nodes, links: [...traversed.values()], gone: [...gone.values()], isCut };
}

function toKey(subject: SubjectRef): string {
  return `${subject.type}/${subject.id}`;
}
