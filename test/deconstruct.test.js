import test from 'node:test';
import assert from 'node:assert/strict';

import { deconstructVideo } from '../src/index.js';

test('deconstructVideo 缺少 llm 时立即抛错', async () => {
  await assert.rejects(
    () => deconstructVideo(Buffer.from('not-a-real-video'), {}),
    /llm/,
  );
});

test('deconstructVideo 空 buffer 抛错', async () => {
  await assert.rejects(
    () => deconstructVideo(Buffer.alloc(0), { llm: async () => '{}' }),
    /视频文件为空/,
  );
});
