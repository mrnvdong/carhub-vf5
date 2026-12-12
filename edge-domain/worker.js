const UPSTREAM = 'https://carhub-vf5.pages.dev';

export default {
  async fetch(request) {
    const incomingUrl = new URL(request.url);
    const targetUrl = new URL(incomingUrl.pathname + incomingUrl.search, UPSTREAM);
    const headers = new Headers(request.headers);
    headers.delete('host');
    headers.set('x-forwarded-host', incomingUrl.host);

    const init = {
      method: request.method,
      headers,
      redirect: 'manual',
    };
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      init.body = request.body;
    }

    const upstreamRes = await fetch(targetUrl.toString(), init);
    const outHeaders = new Headers(upstreamRes.headers);
    const loc = outHeaders.get('location');
    if (loc && loc.startsWith(UPSTREAM)) {
      outHeaders.set('location', incomingUrl.origin + loc.slice(UPSTREAM.length));
    }

    return new Response(upstreamRes.body, {
      status: upstreamRes.status,
      statusText: upstreamRes.statusText,
      headers: outHeaders,
    });
  },
};
