import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildShots,
  parseSceneCutTimes,
  isShotTimingTrustworthy,
  buildSamplingTimes,
  DEFAULT_MAX_SHOTS,
} from '../src/index.js';

test('parseSceneCutTimes 从 showinfo stderr 提取时间戳', () => {
  const stderr = `
    [Parsed_showinfo_1 @ 0x1] n: 0 pts: 0 pts_time:0
    [Parsed_showinfo_1 @ 0x1] n: 1 pts: 100 pts_time:1.5
    [Parsed_showinfo_1 @ 0x1] n: 2 pts: 200 pts_time:3.25
  `;
  assert.deepEqual(parseSceneCutTimes(stderr), [0, 1.5, 3.25]);
});

test('buildShots 从切点构造连续镜头并编号', () => {
  // 0 与 4.0 太近被去重（< 0.4s），实际切点：[0, 2, 5]
  const shots = buildShots([0, 2, 5], 10, DEFAULT_MAX_SHOTS);
  assert.equal(shots.length, 3);
  assert.equal(shots[0].shotNo, 1);
  assert.equal(shots[0].start, 0);
  assert.equal(shots[0].end, 2);
  assert.equal(shots[1].start, 2);
  assert.equal(shots[1].end, 5);
  assert.equal(shots[2].start, 5);
  assert.equal(shots[2].end, 10);
  // 所有镜头连续覆盖全片
  assert.equal(shots[shots.length - 1].end, 10);
});

test('buildShots 无切点返回单镜覆盖全片', () => {
  const shots = buildShots([], 10, DEFAULT_MAX_SHOTS);
  assert.equal(shots.length, 1);
  assert.deepEqual(shots[0], { shotNo: 1, start: 0, end: 10, duration: 10 });
});

test('buildShots 超过 maxShots 时合并到上限', () => {
  const cuts = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  const shots = buildShots(cuts, 10, 3);
  assert.equal(shots.length, 3);
  assert.equal(shots[shots.length - 1].end, 10);
});

test('isShotTimingTrustworthy 拒绝病态分布（超长首镜）', () => {
  // 镜1 67s + 尾部 2~3s：最长镜占比过大
  const shots = [
    { shotNo: 1, start: 0, end: 67, duration: 67 },
    { shotNo: 2, start: 67, end: 69, duration: 2 },
    { shotNo: 3, start: 69, end: 70, duration: 1 },
  ];
  assert.equal(isShotTimingTrustworthy(shots, 70), false);
});

test('isShotTimingTrustworthy 接受正常分布', () => {
  const shots = [
    { shotNo: 1, start: 0, end: 4, duration: 4 },
    { shotNo: 2, start: 4, end: 7, duration: 3 },
    { shotNo: 3, start: 7, end: 10, duration: 3 },
  ];
  assert.equal(isShotTimingTrustworthy(shots, 10), true);
});

test('isShotTimingTrustworthy 拒绝过少镜头', () => {
  const shots = [{ shotNo: 1, start: 0, end: 10, duration: 10 }];
  assert.equal(isShotTimingTrustworthy(shots, 10), false);
});

test('buildSamplingTimes 镜头足够时取每镜中点', () => {
  const shots = [
    { start: 0, end: 4, duration: 4 },
    { start: 4, end: 8, duration: 4 },
    { start: 8, end: 12, duration: 4 },
    { start: 12, end: 16, duration: 4 },
  ];
  const times = buildSamplingTimes(shots, 16, 4);
  assert.deepEqual(times, [2, 6, 10, 14]);
});

test('buildSamplingTimes 镜头不足时用均匀网格补齐', () => {
  const shots = [{ start: 0, end: 4, duration: 4 }];
  const times = buildSamplingTimes(shots, 16, 4);
  // 1 个中点 + 补齐到 4 个
  assert.equal(times.length, 4);
  assert.ok(times.includes(2));
  assert.ok(times.every((t) => t >= 0 && t <= 16));
});
