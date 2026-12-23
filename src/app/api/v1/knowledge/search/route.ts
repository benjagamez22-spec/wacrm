// ============================================================
// POST /api/v1/knowledge/search  (scope: knowledge:read)
//
// Semantic + lexical search over the account's RAG knowledge base.
// Used by the Retell voice agent's `buscar_conocimiento` function.
// ============================================================

import { requireApiKey } from '@/lib/auth/api-context';
import { ok } from '@/lib/api/v1/respond';
import { loadEmbeddingsKey } from '@/lib/ai/config';
import { retrieveKnowledge } from '@/lib/ai/knowledge';
import { AgendaError } from '@/lib/agenda/service';
import {
  agendaErrorResponse,
  optionalNumber,
  optionalString,
  readJsonObject,
  unwrapToolRequest,
} from '@/lib/agenda/http';

export async function POST(request: Request) {
  try {
    const ctx = await requireApiKey(request, 'knowledge:read');
    const raw = await readJsonObject(request);
    const { args } = unwrapToolRequest(raw);
    const query = optionalString(args.query, 'query');
    if (!query) throw new AgendaError('bad_request', "Falta 'query'.", 400);
    const requestedLimit = optionalNumber(args.limit, 'limit') ?? 5;
    const limit = Math.min(Math.max(Math.floor(requestedLimit), 1), 10);

    const { key, corrupt } = await loadEmbeddingsKey(ctx.supabase, ctx.accountId);
    if (corrupt) {
      console.warn('[api/v1/knowledge] embeddings key could not be decrypted; using lexical search');
    }
    const results = await retrieveKnowledge(
      ctx.supabase,
      ctx.accountId,
      { embeddingsApiKey: key },
      query,
      limit
    );
    return ok({
      query,
      results: results.map((content) => ({ content })),
      count: results.length,
      semantic: Boolean(key),
    });
  } catch (error) {
    return agendaErrorResponse(error);
  }
}
