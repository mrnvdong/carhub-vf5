import test from 'node:test';
import assert from 'node:assert/strict';
import { handleBmkfOtaRequest } from '../functions/_lib/bmkfOta.ts';

function createMockEnv(initial: Record<string, any> = {}) {
  const store = new Map<string, any>(Object.entries(initial));
  return {
    CARHUB_KV: {
      async get(key: string, type?: string) {
        const val = store.get(key);
        if (val === undefined) return null;
        if (type === 'json') return typeof val === 'string' ? JSON.parse(val) : val;
        if (type === 'arrayBuffer') {
          if (val instanceof ArrayBuffer) return val;
          if (val instanceof Uint8Array) return val.buffer;
          return new TextEncoder().encode(String(val)).buffer;
        }
        return typeof val === 'string' ? val : JSON.stringify(val);
      },
    },
  };
}

test('handleBmkfOtaRequest returns available:false when KV has no published release yet', async () => {
  const env = createMockEnv();
  const req = new Request('https://car.nguyendong.cv/api/bmkf-update');
  const res = await handleBmkfOtaRequest(req, new URL(req.url), env);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.available, false);
  assert.equal(body.versionCode, 0);
});

test('handleBmkfOtaRequest serves manifest JSON and binary APK download with SHA-256 headers', async () => {
  const fakeApk = new Uint8Array(2048).fill(0x50);
  const env = createMockEnv({
    'bmkf_tv_ota:manifest_v1': {
      appId: 'com.bmkf.tv',
      versionCode: 20,
      versionName: '3.6.0',
      sha256: 'abc123def456',
      sizeBytes: 2048,
      forceUpdate: false,
      releaseNotes: 'Auto OTA upgrade test',
      publishedAt: '2026-12-16T08:40:00Z',
    },
    'bmkf_tv_ota:apk_latest': fakeApk.buffer,
  });

  const manifestReq = new Request('https://car.nguyendong.cv/api/bmkf-update');
  const manifestRes = await handleBmkfOtaRequest(manifestReq, new URL(manifestReq.url), env);
  assert.equal(manifestRes.status, 200);
  const manifestJson = await manifestRes.json();
  assert.equal(manifestJson.available, true);
  assert.equal(manifestJson.versionCode, 20);
  assert.equal(manifestJson.versionName, '3.6.0');
  assert.equal(manifestJson.apkUrl, 'https://car.nguyendong.cv/api/bmkf-update?action=apk&v=20');
  assert.equal(
    manifestJson.fallbackApkUrl,
    'https://carhub-vf5.pages.dev/api/bmkf-update?action=apk&v=20'
  );

  const apkReq = new Request('https://car.nguyendong.cv/api/bmkf-update?action=apk&v=20');
  const apkRes = await handleBmkfOtaRequest(apkReq, new URL(apkReq.url), env);
  assert.equal(apkRes.status, 200);
  assert.equal(apkRes.headers.get('Content-Type'), 'application/vnd.android.package-archive');
  assert.equal(
    apkRes.headers.get('Content-Disposition'),
    'attachment; filename="BMKF-TV-v3.6.0.apk"'
  );
  assert.equal(apkRes.headers.get('X-APK-SHA256'), 'abc123def456');
  assert.match(apkRes.headers.get('Cache-Control') || '', /immutable/);
  const dlBuf = await apkRes.arrayBuffer();
  assert.equal(dlBuf.byteLength, 2048);
});
