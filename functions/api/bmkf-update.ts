// Cloudflare Pages Function endpoint for /api/bmkf-update (on carhub-vf5.pages.dev)
import { handleBmkfOtaRequest } from '../_lib/bmkfOta';

export const onRequest: PagesFunction = async (context) => {
  const incomingUrl = new URL(context.request.url);
  return handleBmkfOtaRequest(context.request, incomingUrl, context.env, (p) =>
    context.waitUntil(p)
  );
};
