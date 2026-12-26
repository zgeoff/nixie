import { PlaceRefusedError } from '../network/place-refused-error.ts';

interface RuledOutOptions {
  readonly canClear: boolean;
}

// Thrown when the rules, or a restored store, keep work with no action from a place. Health shows such
// a place, so a worker that meets one has not failed.
export class RuledOutError extends PlaceRefusedError {
  constructor(place: string, reason: string, options: RuledOutOptions) {
    super(place, reason, options);

    this.name = 'RuledOutError';
  }
}
