import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanTranslatedVietnameseCue,
  handleAiSubRequest,
  parseIndexedLlmOutput,
} from '../functions/_lib/aiSubtitleTranslator.ts';

test('parseIndexedLlmOutput preserves multi-line subtitle breaks and matches exact indices', () => {
  const raw = `
[10] Chúng ta phải rời đi trước bình minh. ||| Stilgar đang chờ ở phía Nam.
[11] Đừng nhìn lại phía sau, Paul.
[12] Hãy tin ở tôi!
`;
  const map = parseIndexedLlmOutput(raw, [10, 11, 12]);
  assert.equal(map.size, 3);
  assert.equal(
    map.get(10),
    'Chúng ta phải rời đi trước bình minh.\nStilgar đang chờ ở phía Nam.'
  );
  assert.equal(map.get(11), 'Đừng nhìn lại phía sau, Paul.');
  assert.equal(cleanTranslatedVietnameseCue('[99] Xin chào ||| Tạm biệt'), 'Xin chào\nTạm biệt');
});

test('handleAiSubRequest uses Workers AI and caches batch in CARHUB_KV for instant second hit', async () => {
  const kvStore = new Map<string, string>();
  let aiCalls = 0;

  const mockEnv = {
    CARHUB_KV: {
      async get(key: string, type?: string) {
        const val = kvStore.get(key);
        if (!val) return null;
        return type === 'json' ? JSON.parse(val) : val;
      },
      async put(key: string, value: string) {
        kvStore.set(key, value);
      },
    },
    AI: {
      async run(_model: string, _input: any) {
        aiCalls++;
        return {
          response: '[0] Anh phải nghe em nói.\n[1] Phương Nam rất nguy hiểm. ||| Đừng đi một mình.',
        };
      },
    },
  };

  const payload = {
    movieTitle: 'Dune: Part Two',
    sourceLang: 'en',
    lines: [
      { i: 0, t: 'You have to listen to me.' },
      { i: 1, t: 'The South is dangerous.\nDo not go alone.' },
    ],
  };

  const req1 = new Request('https://car.nguyendong.cv/api/ai-sub', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const res1 = await handleAiSubRequest(req1, mockEnv);
  assert.equal(res1.status, 200);
  const json1 = await res1.json();
  assert.equal(json1.ok, true);
  assert.equal(json1.cached, false);
  assert.equal(aiCalls, 1);
  assert.equal(json1.lines.length, 2);
  assert.equal(json1.lines[0].t, 'Anh phải nghe em nói.');
  assert.equal(json1.lines[1].t, 'Phương Nam rất nguy hiểm.\nĐừng đi một mình.');

  // Second request hits KV cache directly (0 extra AI calls!)
  const req2 = new Request('https://car.nguyendong.cv/api/ai-sub', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const res2 = await handleAiSubRequest(req2, mockEnv);
  const json2 = await res2.json();
  assert.equal(json2.cached, true);
  assert.equal(json2.engine, 'kv-cache');
  assert.equal(aiCalls, 1);
  assert.equal(json2.lines[0].t, 'Anh phải nghe em nói.');
});
