// Cloudflare Pages Function fallback for /api/watch-sync
import { handleWatchSyncRequest } from '../_lib/watchSync';

export async function onRequestOptions(context: any) {
  return handleWatchSyncRequest(context.request, new URL(context.request.url), context.env);
}

export async function onRequestGet(context: any) {
  return handleWatchSyncRequest(context.request, new URL(context.request.url), context.env);
}

export async function onRequestPost(context: any) {
  return handleWatchSyncRequest(context.request, new URL(context.request.url), context.env);
}
