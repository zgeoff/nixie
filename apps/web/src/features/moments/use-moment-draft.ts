import { useState } from 'react';

export interface MomentDraft<Value> {
  readonly value: Value;

  // whether another device changed the same thing after you started
  readonly isOutdated: boolean;
  readonly change: (value: Value) => void;
  readonly takeLatest: () => void;
  readonly keepDraft: () => void;
}

interface DraftState<Value> {
  // what the moment held when you started
  readonly base: Value;
  readonly value: Value;
}

// What you type over one part of a moment. It follows the moment until you change it. From then on it
// stays, and a change to that part from elsewhere waits for you to pick between the two.
export function useMomentDraft<Value>(latest: Value): MomentDraft<Value> {
  const [state, setState] = useState<DraftState<Value>>({ base: latest, value: latest });
  const isEdited = !isSameValue(state.value, state.base) && !isSameValue(state.value, latest);
  const current = isEdited ? state : { base: latest, value: latest };

  return {
    value: current.value,
    isOutdated: !isSameValue(current.base, latest),
    change: (value) => {
      setState({ base: current.base, value });
    },
    takeLatest: () => {
      setState({ base: latest, value: latest });
    },
    keepDraft: () => {
      setState({ base: latest, value: current.value });
    },
  };
}

function isSameValue(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}
