import { afterEach, beforeEach } from 'bun:test';
import { clearCodingVocabulary, fillCodingVocabulary } from '../vocabulary/fill-coding-vocabulary';

// The core lists name no coding kind until a server fills them, so each test starts with the
// vocabulary that a server with coding fills and ends with none.
beforeEach(() => {
  fillCodingVocabulary();
});

afterEach(() => {
  clearCodingVocabulary();
});
