/**
 * 镜头检测（Scene Cut Detection）—— 纯通用实现，无私有依赖。
 *
 * 兼容 ffmpeg 4.1.x（无 scdet 滤镜）：用 select='gt(scene,T)' + showinfo
 * 从 stderr 解析 pts_time 得到切点，切点之间的区间即镜头。
 *
 * 职责：
 *  - detectSceneCuts(videoBuffer, opts)：返回镜头边界 [{ start, end, duration, shotNo }] + 视频元数据。
 *    ffmpeg 不可用 / 无切点 → degraded 降级（调用方用均匀抽帧兜底）。
 *  - extractFramesAt(videoBuffer, times[])：按时间点抽帧（每镜中点 1 帧）。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createCodeError, getFfmpegPath, getFfprobePath, runBin } from './ffmpeg.js';
import { logger } from './logger.js';

// 场景检测阈值。0.3 对真实内容（镜头间差异中等）偏高，容易把整段视频检成
// “镜1 0~67s + 尾部几个强切点”的病态分布；默认 0.15 对多数内容可用，
// 低对比度 / 暗部内容再降到 FALLBACK_THRESHOLD 兜底（两档取切点更多者）。
export const DEFAULT_THRESHOLD = 0.15;
export const FALLBACK_THRESHOLD = 0.04;
export const DEFAULT_MAX_SHOTS = 10;
// 相邻切点去重阈值（秒）：太近的切点视为同一镜
export const MIN_SHOT_DURATION = 0.4;
// 清理阈值（秒）：低于该时长的镜头并入相邻较短一侧。
export const MIN_SHOT_CLEANUP = 1;

/** ffprobe 读视频时长 / 分辨率；失败时字段为 null，不阻塞。 */
export async function probeVideoMeta(inputPath) {
  const meta = { duration: null, width: null, height: null };
  const ffprobePath = getFfprobePath();
  if (!ffprobePath) return meta;
  try {
    const { stdout } = await runBin(ffprobePath, [
      '-v', 'error', '-print_format', 'json',
      '-show_entries', 'format=duration:stream=width,height,codec_type',
      inputPath,
    ]);
    const parsed = JSON.parse(stdout || '{}');
    meta.duration = Number(parsed.format?.duration) || null;
    const vs = (parsed.streams || []).find((s) => s.codec_type === 'video');
    meta.width = vs?.width || null;
    meta.height = vs?.height || null;
  } catch (e) {
    logger.warn('[ShotDetector] ffprobe 元数据读取失败', e);
  }
  return meta;
}

/**
 * 镜头检测。返回：
 *  - ok: true  → { shots, videoMeta, detection: 'scenes' }
 *  - ok: false → { shots: null, videoMeta, degraded: true, error, detection: 'uniform' }
 *    调用方在 degraded 时用均匀 N 帧兜底。
 */
export async function detectSceneCuts(videoBuffer, { threshold = DEFAULT_THRESHOLD, maxShots = DEFAULT_MAX_SHOTS } = {}) {
  const ffmpegPath = getFfmpegPath();
  if (!ffmpegPath) {
    return {
      ok: false,
      shots: null,
      videoMeta: { duration: null, width: null, height: null },
      degraded: true,
      detection: 'uniform',
      error: 'FFMPEG_UNAVAILABLE',
    };
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vd-shot-detect-'));
  const inputPath = path.join(tmpDir, 'input_video');
  try {
    fs.writeFileSync(inputPath, videoBuffer);
    const videoMeta = await probeVideoMeta(inputPath);

    // 阈值梯级：默认阈值 + 低阈值兜底，两档都跑，取去重后镜头更多的一档。
    const ladder = Array.from(new Set([threshold, FALLBACK_THRESHOLD]));
    let best = null;
    let lastError = null;
    for (const t of ladder) {
      try {
        const { stderr } = await runBin(ffmpegPath, [
          '-y', '-i', inputPath,
          '-vf', `select='gt(scene,${t})',showinfo`,
          '-vsync', 'vfr', '-f', 'null', '-',
        ]);
        const cuts = parseSceneCutTimes(stderr);
        const shots = buildShots(cuts, videoMeta.duration, maxShots);
        if (!best || shots.length > best.shots.length) {
          best = { shots, cutCount: cuts.length, threshold: t };
        }
      } catch (err) {
        lastError = err;
      }
    }
    if (!best) {
      return {
        ok: false,
        shots: null,
        videoMeta,
        degraded: true,
        detection: 'uniform',
        error: lastError?.message || 'SCENE_DETECT_FAILED',
      };
    }

    if (best.shots.length < 2) {
      return {
        ok: false,
        shots: null,
        videoMeta,
        degraded: true,
        detection: 'uniform',
        error: 'NO_SHOTS',
      };
    }

    return {
      ok: true,
      shots: best.shots,
      videoMeta,
      detection: 'scenes',
      degraded: false,
      threshold: best.threshold,
      cutCount: best.cutCount,
    };
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* 忽略清理失败 */ }
  }
}

/** 从 ffmpeg stderr 的 showinfo 输出里解析切点时间戳（秒）。 */
export function parseSceneCutTimes(stderr) {
  const times = [];
  const re = /\[Parsed_showinfo[^\]]*\]\s+n:\s*\d+\s+pts:\s*\d+\s+pts_time:([0-9.]+)/g;
  let m;
  while ((m = re.exec(stderr)) !== null) {
    const t = Number(m[1]);
    if (Number.isFinite(t)) times.push(t);
  }
  return times;
}

/**
 * 切点 → 镜头区间，并做去重 / 上限裁剪。
 * - 首尾切点修正：太靠近 0 或 duration 的切点丢弃；
 * - 切点去重：与上一镜头间距小于 MIN_SHOT_DURATION 的并入上一镜；
 * - 超限（> maxShots）：反复合并最短相邻镜。
 */
export function buildShots(cutTimes, duration, maxShots = DEFAULT_MAX_SHOTS) {
  const total = duration && duration > 0 ? duration : null;
  if (!total) return [];
  const times = [0, ...cutTimes]
    .filter((t) => Number.isFinite(t) && t >= 0 && t <= total)
    .sort((a, b) => a - b);
  // 切点去重
  const deduped = [0];
  for (const t of times) {
    const last = deduped[deduped.length - 1];
    if (t - last >= MIN_SHOT_DURATION) deduped.push(t);
  }
  // 丢末尾过近切点
  while (deduped.length > 1 && total - deduped[deduped.length - 1] < MIN_SHOT_DURATION) deduped.pop();
  if (deduped.length === 1) {
    return [{ shotNo: 1, start: 0, end: total, duration: total }];
  }

  let shots = [];
  for (let i = 0; i < deduped.length; i++) {
    const start = deduped[i];
    const end = i + 1 < deduped.length ? deduped[i + 1] : total;
    shots.push({ start, end, duration: end - start });
  }
  // 合并到上限
  while (shots.length > maxShots) {
    shots = mergeShortestAdjacent(shots);
  }
  // 清理过短镜头：并入相邻较短的一侧，保持连续覆盖
  while (true) {
    const idx = shots.findIndex((s) => s.duration < MIN_SHOT_CLEANUP);
    if (idx === -1) break;
    const left = idx > 0 ? shots[idx - 1] : null;
    const right = idx < shots.length - 1 ? shots[idx + 1] : null;
    if (!left && !right) break;
    if (!left || (right && right.duration < left.duration)) {
      shots[idx + 1] = { ...right, start: shots[idx].start, duration: shots[idx].duration + right.duration };
      shots.splice(idx, 1);
    } else {
      shots[idx - 1] = { ...left, end: shots[idx].end, duration: left.duration + shots[idx].duration };
      shots.splice(idx, 1);
    }
  }
  return shots.map((s, i) => ({ shotNo: i + 1, ...s }));
}

/** 合并最短镜到相邻较短的镜，直到镜头数收敛。 */
export function mergeShortestAdjacent(shots) {
  let shortestIdx = 0;
  let shortestLen = Infinity;
  shots.forEach((s, i) => {
    if (s.duration < shortestLen) {
      shortestLen = s.duration;
      shortestIdx = i;
    }
  });
  const left = shortestIdx > 0 ? shots[shortestIdx - 1] : null;
  const right = shortestIdx < shots.length - 1 ? shots[shortestIdx + 1] : null;
  const mergeInto = left && right
    ? (left.duration <= right.duration ? 'left' : 'right')
    : (left ? 'left' : 'right');
  if (mergeInto === 'left') {
    return shots.map((s, i) => {
      if (i === shortestIdx - 1) return { ...s, end: shots[shortestIdx].end, duration: s.duration + shots[shortestIdx].duration };
      if (i === shortestIdx) return null;
      return s;
    }).filter(Boolean);
  }
  return shots.map((s, i) => {
    if (i === shortestIdx) return null;
    if (i === shortestIdx + 1) return { ...s, start: shots[shortestIdx].start, duration: s.duration + shots[shortestIdx].duration };
    return s;
  }).filter(Boolean);
}

/**
 * 按时间点抽帧（每镜中点 1 帧）。时间超出 [0, duration] 的会被 clamp。
 * 返回 Buffer[]，帧与入参 times 一一对应；单帧失败跳过（可能少于入参数量）。
 */
export async function extractFramesAt(videoBuffer, times, { duration = null } = {}) {
  const ffmpegPath = getFfmpegPath();
  if (!ffmpegPath) throw createCodeError('ffmpeg 静态二进制不可用', 'FFMPEG_UNAVAILABLE');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vd-shot-frames-'));
  const inputPath = path.join(tmpDir, 'input_video');
  try {
    fs.writeFileSync(inputPath, videoBuffer);
    const frames = [];
    for (let i = 0; i < times.length; i++) {
      let t = Number(times[i]);
      if (!Number.isFinite(t) || t < 0) t = 0;
      if (duration && t >= duration) t = Math.max(0, duration - 0.05);
      const out = path.join(tmpDir, `frame_${i}.jpg`);
      try {
        await runBin(ffmpegPath, [
          '-y', '-ss', String(t), '-i', inputPath,
          '-frames:v', '1', '-q:v', '4',
          out,
        ]);
        if (fs.existsSync(out)) frames.push(fs.readFileSync(out));
      } catch (err) {
        logger.warn('[ShotDetector] 单帧抽取失败，跳过', { t, err });
      }
    }
    if (!frames.length) throw new Error('抽帧结果为空');
    return frames;
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* 忽略清理失败 */ }
  }
}

export default {
  DEFAULT_THRESHOLD,
  FALLBACK_THRESHOLD,
  DEFAULT_MAX_SHOTS,
  detectSceneCuts,
  extractFramesAt,
  parseSceneCutTimes,
  buildShots,
};
