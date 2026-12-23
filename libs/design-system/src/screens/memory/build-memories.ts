import { memoryPhrases } from './memory-phrases.ts';
import { moreMemoryPhrases } from './more-memory-phrases.ts';
import type { Day, Phrases, RememberedMemory, WrittenMemory } from './types.ts';

interface MemoryPlan {
  // how many memories each topic holds, the written ones included
  readonly counts: Readonly<Record<string, number>>;
  readonly endingCount: number;
  readonly guessCount: number;
  readonly putAwayCount: number;
  readonly restingCount: number;
  readonly written: readonly WrittenMemory[];
}

// Written memories first, then ones made from phrases until each topic is as full as the plan says.
// The same plan always gives the same memories.
export function buildMemories(plan: MemoryPlan): readonly RememberedMemory[] {
  const known = plan.written.filter((memory) => memory.isPutAway !== true);
  const putAwayCount = plan.putAwayCount - (plan.written.length - known.length);
  const guessCount = plan.guessCount - known.filter((memory) => memory.source === 'guess').length;

  const endingCount =
    plan.endingCount - known.filter((memory) => memory.endsAt !== undefined).length;

  const drafts = Object.entries(plan.counts).flatMap(([topic, count]) =>
    buildDrafts(topic, count - known.filter((memory) => memory.topic === topic).length),
  );

  return [
    ...plan.written.map((memory, index) => buildWritten(memory, index)),
    ...drafts.map((draft, index) =>
      buildMade(draft, index, {
        isEnding: isSpread(index, endingCount, drafts.length),
        isGuess: isSpread(index, guessCount, drafts.length),
        isResting: isSpread(drafts.length - index - 1, plan.restingCount, drafts.length),
      }),
    ),
    ...buildDrafts('Neighbours', putAwayCount).map((draft, index) => buildPutAway(draft, index)),
  ];
}

const phrases: Readonly<Record<string, Phrases>> = { ...memoryPhrases, ...moreMemoryPhrases };

type MemoryDraft = Pick<RememberedMemory, 'text' | 'topic'>;

function buildDrafts(topic: string, count: number): MemoryDraft[] {
  const facts = phrases[topic]?.facts ?? [];
  const subjects = phrases[topic]?.subjects ?? [];

  return Array.from({ length: Math.max(count, 0) }, (_, index) => {
    const subject = subjects[index % subjects.length] ?? '';

    // moves on one fact each time round the subjects, so no pair comes up twice
    const fact = facts[(index + Math.floor(index / subjects.length)) % facts.length] ?? '';

    return { text: `${subject} ${fact}`, topic };
  });
}

const LAST_USED: Day = '2026-11-08';

function buildWritten(memory: WrittenMemory, index: number): RememberedMemory {
  return {
    isKept: false,
    isPutAway: false,
    ...memory,
    id: `written-${index}`,
    usedAt: LAST_USED,
  };
}

interface MadeMarks {
  readonly isEnding: boolean;
  readonly isGuess: boolean;
  readonly isResting: boolean;
}

const MONTH_END: Day = '2026-11-28';

function buildMade(draft: MemoryDraft, index: number, marks: MadeMarks): RememberedMemory {
  const usedOnDay = marks.isResting ? 220 + (index % 70) : 305 + (index % 5);

  return {
    ...draft,
    id: `made-${index}`,
    isKept: false,
    isPutAway: false,
    learnedAt: formatDayOfYear((index * 37) % 300),
    source: marks.isGuess ? 'guess' : pickSource(index),
    usedAt: formatDayOfYear(usedOnDay),
    ...(marks.isEnding && { endsAt: MONTH_END }),
  };
}

const YEAR_START_MS = Date.UTC(2026, 0, 1);
const DAY_MS = 86_400_000;

function formatDayOfYear(day: number): Day {
  return new Date(YEAR_START_MS + day * DAY_MS).toISOString().slice(0, 10);
}

function pickSource(index: number) {
  return (['told', 'email', 'told', 'web'] as const)[index % 4] ?? 'told';
}

// whether this place is one of `count`, spread evenly over `total`
function isSpread(index: number, count: number, total: number): boolean {
  return Math.floor(((index + 1) * count) / total) > Math.floor((index * count) / total);
}

function buildPutAway(draft: MemoryDraft, index: number): RememberedMemory {
  return {
    ...draft,
    id: `put-away-${index}`,
    isKept: false,
    isPutAway: true,
    learnedAt: formatDayOfYear(index * 5),
    source: pickSource(index),
    usedAt: formatDayOfYear(200),
  };
}
