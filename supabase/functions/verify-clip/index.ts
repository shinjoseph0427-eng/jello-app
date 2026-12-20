import { handleVerifyClip } from './handler.ts';

Deno.serve((request) => handleVerifyClip(request));
