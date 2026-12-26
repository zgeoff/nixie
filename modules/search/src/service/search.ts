import { createSearchService } from './create-search-service.ts';
import { createSearchUse } from './create-search-use.ts';

// The distribution turns the service on with search.create(), and a feature makes its own events
// searchable with search.use().
export const search = { create: createSearchService, use: createSearchUse };
