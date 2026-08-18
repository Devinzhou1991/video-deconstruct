/**
 * 拆解管线核心：把视频 Buffer 拆解为「拆解包」。
 *
 * 与模型解耦：调用方注入 `llm` 函数（多模态，接收 system / user 文本 + 图片 base64）。
 * 任何多模态模型（OpenAI / Gemini / Claude / 本地）都能接入。
 */
import sharp from 'sharp';

import { detectSceneCuts, extractFramesAt } from './shotDetector.js';
import { extractVideoFrames, DEFAULT_FRAME_COUNT } from './frames.js';
import { buildPrompt, parseJson, FRAME_COUNT } from './prompt.js';
import { logger } from './logger.js';

// 镜头时序可信度门槛：镜头太少 / 平均镜长过粗 / 最长镜占比过大时，视为病态分布。
const MIN_TRUSTED_SHOTS = 3;
const MAX_AVG_SHOT_DURATION = 12;
const MAX_DOMINANT_SHOT_RATIO = 0.6;

// 采样时间的最小间距（秒）与最大采样点数。
const MIN_SAMPLE_SPACING = 0.05;
const MAX_SAMPLE_COUNT = 16;

/** 镜头时序是否可信：防止病态分布被当作真值喂给模型。 */
export function isShotTimingTrustworthy(shots, duration) {
  if (!shots || shots.length < MIN_TRUSTED_SHOTS) return false;
  const total = Number(duration) || 0;
  if (!total || total <= 0) return false;
  const maxDur = Math.max(...shots.map((s) => s.duration));
  const avgDur = shots.reduce((sum, s) => sum + s.duration, 0) / shots.length;
  return avgDur <= MAX_AVG_SHOT_DURATION && maxDur / total < MAX_DOMINANT_SHOT_RATIO;
}

/** 镜头采样时间表：每镜中点 + 不足 minCount 时用均匀网格补齐。 */
export function buildSamplingTimes(shots, duration, minCount = FRAME_COUNT) {
  const total = Number(duration) || 0;
  const mids = (Array.isArray(shots) ? shots : [])
    .map((s) => (s.start + s.end) / 2)
    .filter((t) => Number.isFinite(t) && t >= 0 && t <= total);
  if (mids.length >= minCount) return mids.slice(0, MAX_SAMPLE_COUNT).sort((a, b) => a - b);
  if (total <= 0) return mids;
  const taken = [...mids];
  const step = total / minCount;
  for (let i = 0; i < minCount && taken.length < minCount; i++) {
    const t = (i + 0.5) * step;
    if (taken.every((x) => Math.abs(x - t) >= MIN_SAMPLE_SPACING)) taken.push(t);
  }
  if (taken.length < minCount) {
    const fine = total / (minCount * 8);
    for (let i = 0; i < minCount * 8 && taken.length < minCount; i++) {
      const t = Math.min(total - 0.05, (i + 0.5) * fine);
      if (taken.every((x) => Math.abs(x - t) >= MIN_SAMPLE_SPACING)) taken.push(t);
    }
  }
  return taken.slice(0, MAX_SAMPLE_COUNT).sort((a, b) => a - b);
}

/** 压缩关键帧，控制 token 与传输体积。 */
async function compressFrames(frames) {
  return Promise.all(frames.map(async (buf) => {
    try {
      return await sharp(buf)
        .resize(1024, 1024, { fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 80 })
        .toBuffer();
    } catch {
      return buf;
    }
  }));
}

/**
 * 拆解视频 Buffer。
 *
 * @param {Buffer} videoBuffer 视频二进制
 * @param {object} [options]
 * @param {(args: {system: string, user: string, images: string[]}) => Promise<string>} options.llm
 *   多模态调用函数。images 为 base64 编码的 jpeg（不含 data: 前缀）。
 *   必须返回模型正文文本（JSON 字符串）。
 * @param {number} [options.frameCount] 均匀抽帧数量（默认 12）
 * @param {number} [options.maxTokens] 传给 llm 的建议最大 token（默认 4000）
 * @param {number} [options.timeoutMs] 单次 llm 调用超时（默认 120000）
 * @param {number} [options.maxRetries] 空内容重试次数（默认 3）
 * @returns {Promise<{analysis: object, videoMeta: object}>}
 */
export async function deconstructVideo(buffer, options = {}) {
  if (!buffer || !buffer.length) throw new Error('视频文件为空');

  const {
    llm,
    frameCount = DEFAULT_FRAME_COUNT,
    maxTokens = 4000,
    maxRetries = 3,
  } = options;

  if (typeof llm !== 'function') {
    throw new Error('必须通过 options.llm 注入多模态模型调用函数');
  }

  // 镜头检测：成功则按镜头中点抽帧，失败/降级则均匀 N 帧兜底
  const detected = await detectSceneCuts(buffer);
  let frames = null;
  let meta = detected.videoMeta || {};
  let shots = null;
  let detection = detected.detection || 'uniform';
  let degraded = Boolean(detected.degraded);
  if (detected.ok && detected.shots?.length && isShotTimingTrustworthy(detected.shots, meta.duration)) {
    shots = detected.shots;
    detection = 'scenes';
    degraded = false;
    try {
      const times = buildSamplingTimes(shots, meta.duration, frameCount);
      frames = await extractFramesAt(buffer, times, { duration: meta.duration });
    } catch (err) {
      logger.warn('[Deconstruct] 镜头抽帧失败，退回均匀抽帧', err);
      frames = null;
    }
  } else if (detected.ok && detected.shots?.length) {
    logger.warn('[Deconstruct] 镜头时序不可信（镜头过少 / 平均镜长过粗 / 超长首镜），退回均匀抽帧');
  }
  // 兜底：检测失败 / 抽帧不足时，一律均匀抽满 frameCount 帧
  if (!frames || frames.length < frameCount) {
    const uniform = await extractVideoFrames(buffer, frameCount);
    frames = uniform.frames;
    meta = uniform.meta;
    detection = 'uniform';
    degraded = true;
  }
  const compressed = await compressFrames(frames);

  const prompt = buildPrompt({ shots, duration: meta.duration, frameCount: frames.length });
  const images = compressed.map((buf) => buf.toString('base64'));

  // 空内容重试：推理模型偶发把 token 用在推理上、content 为空。
  let raw = null;
  let lastError = null;
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const text = await llm({
        system: prompt.system,
        user: prompt.user,
        images,
        model: options.model,
        maxTokens,
      });
      if (text && String(text).trim()) {
        raw = parseJson(text);
        break;
      }
      logger.warn('[Deconstruct] 模型返回空内容，重试', { attempt });
    } catch (err) {
      lastError = err;
      logger.warn('[Deconstruct] 模型调用失败，重试', { attempt, err });
    }
  }
  if (!raw) throw lastError || new Error('模型返回空内容');

  return {
    analysis: raw,
    videoMeta: {
      duration: meta.duration,
      width: meta.width,
      height: meta.height,
      frameCount: frames.length,
      shotCount: shots?.length || null,
      detection,
      degraded,
    },
  };
}
