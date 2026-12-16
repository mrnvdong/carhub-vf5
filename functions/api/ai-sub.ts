// Cloudflare Pages Function endpoint for /api/ai-sub (on carhub-vf5.pages.dev)
import { handleAiSubRequest } from '../_lib/aiSubtitleTranslator';

export const onRequest: PagesFunction = async (context) => {
  return handleAiSubRequest(context.request, context.env, (p) => context.waitUntil(p));
};
