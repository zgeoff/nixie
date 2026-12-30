import type { ReadTx, SubjectRef } from '@heynixie/kernel';
import { NOTE_SUBJECT_TYPE } from '../constants.ts';
import { readLinks } from '../reads/read-links.ts';
import type { LinkType, LinksTable, NotebookScope } from '../types.ts';
import { collectNeighbors } from './collect-neighbors.ts';
import type { Neighbor } from './collect-neighbors.ts';

export interface WalkRequest {
  readonly startID: string;
  readonly hops: number;
  readonly types: readonly LinkType[] | undefined;
  readonly maxRecords: number;

  // Whether a record is out of the reader's reach. Left out: none is.
  readonly probeHidden?: (subject: SubjectRef) => Promise<boolean>;
}

export interface WalkNode {
  readonly subject: SubjectRef;
  readonly hops: number;
}

export interface Walked {
  readonly nodes: readonly WalkNode[];
  readonly links: readonly LinksTable[];
  readonly gone: readonly SubjectRef[];

  // the targets of links that are out of reach, by type and ID
  readonly hidden: ReadonlySet<string>;
  readonly isCut: boolean;
}

// One hop at a time, visiting each record once and following links both ways.
export async function readWalk(tx: ReadTx<NotebookScope>, request: WalkRequest): Promise<Walked> {
  const links = await readLinks(tx);

  const start: SubjectRef = { type: NOTE_SUBJECT_TYPE, id: request.startID };
  const nodes: WalkNode[] = [{ subject: start, hops: 0 }];

  const seen = new Set([toKey(start)]);
  const gone = new Map<string, SubjectRef>();
  const traversed = new Map<string, LinksTable>();
  const hidden = new Set<string>();

  let frontier: readonly SubjectRef[] = [start];
  let isCut = false;

  for (let hops = 1; hops <= request.hops && frontier.length > 0; hops += 1) {
    const next: SubjectRef[] = [];

    for (const neighbor of frontier.flatMap((from) =>
      collectNeighbors(links, from, request.types),
    )) {
      const key = toKey(neighbor.subject);
      const isNew = !seen.has(key) && !gone.has(key);
      const standing = isNew ? await readStanding(tx, request, neighbor.subject) : 'seen';

      if (standing === 'hidden') {
        // a link from a record out of reach stays out whole, and one to it keeps its type alone
        if (isTargetOf(neighbor, key)) {
          hidden.add(key);
          traversed.set(neighbor.link.event_id, neighbor.link);
        }

        continue;
      }

      if (standing === 'gone') {
        gone.set(key, neighbor.subject);
      }

      if (standing === 'there') {
        if (nodes.length >= request.maxRecords) {
          isCut = true;
          continue;
        }

        seen.add(key);
        nodes.push({ subject: neighbor.subject, hops });
        next.push(neighbor.subject);
      }

      traversed.set(neighbor.link.event_id, neighbor.link);
    }

    frontier = next;
  }

  return { nodes, links: [...traversed.values()], gone: [...gone.values()], hidden, isCut };
}

function toKey(subject: SubjectRef): string {
  return `${subject.type}/${subject.id}`;
}

async function readStanding(
  tx: ReadTx<NotebookScope>,
  request: WalkRequest,
  subject: SubjectRef,
): Promise<'gone' | 'hidden' | 'there'> {
  // reach comes first, so a record out of reach stays hidden once it is forgotten
  const isHidden = await request.probeHidden?.(subject);

  if (isHidden === true) {
    return 'hidden';
  }

  return (await tx.readSubjectState(subject)) === 'present' ? 'there' : 'gone';
}

function isTargetOf(neighbor: Neighbor, key: string): boolean {
  return key === toKey({ type: neighbor.link.to_type, id: neighbor.link.to_id });
}
