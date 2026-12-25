// How many operations a search finds when the model names no limit.
export const DEFAULT_SEARCH_LIMIT = 5;

// The part of a query that a search reads. It compares each of its words with every operation while
// nixie waits, so a page passed by mistake would hold up everything else.
export const QUERY_LIMIT_CHARACTERS = 500;
