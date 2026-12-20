import { handleModeration } from './handler.ts';

Deno.serve((request) => handleModeration(request));
