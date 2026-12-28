// Cloudflare Pages Function endpoint for /api/cinema-dub (Tier-2 Cinema Voice Stem Delivery)
import { handleCinemaDubRequest } from '../_lib/cinemaDub';

export const onRequest: PagesFunction = async (context) => {
  const incomingUrl = new URL(context.request.url);
  return handleCinemaDubRequest(context.request, incomingUrl, context.env);
};
