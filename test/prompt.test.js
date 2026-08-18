import test from 'node:test';
import assert from 'node:assert/strict';

import { buildPrompt, buildTimingLine, parseJson } from '../src/index.js';

test('buildPrompt 输出 system + user 文本', () => {
  const p = buildPrompt({ shots: null, duration: 10, frameCount: 12 });
  assert.equal(typeof p.system, 'string');
  assert.ok(p.system.includes('拆解包'));
  assert.ok(p.user.includes('JSON'));
});

test('buildTimingLine 有镜头边界时描述镜头区间', () => {
  const line = buildTimingLine({
    shots: [
      { shotNo: 1, start: 0, end: 4 },
      { shotNo: 2, start: 4, end: 8 },
    ],
    duration: 8,
  });
  assert.ok(line.includes('镜1 0.0-4.0s'));
  assert.ok(line.includes('镜2 4.0-8.0s'));
  assert.ok(line.includes('全片约 8 秒'));
});

test('buildTimingLine 无镜头时退化均匀抽帧描述', () => {
  const line = buildTimingLine({ shots: null, duration: 12, frameCount: 12 });
  assert.ok(line.includes('均匀抽取了 12 帧'));
});

test('parseJson 解析纯 JSON', () => {
  assert.deepEqual(parseJson('{"a": 1}'), { a: 1 });
});

test('parseJson 容忍 markdown 围栏与尾逗号', () => {
  assert.deepEqual(parseJson('```json\n{"a": 1,}\n```'), { a: 1 });
});

test('parseJson 截取首尾大括号', () => {
  assert.deepEqual(parseJson('前缀 {"a": [1,2]} 后缀'), { a: [1, 2] });
});

test('parseJson 空内容抛错', () => {
  assert.throws(() => parseJson(''), /空内容/);
});
