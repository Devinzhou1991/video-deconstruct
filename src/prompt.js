/**
 * 拆解 Prompt 与 schema 构建（导演级 JSON 拆解包）。
 * 纯文本生成，无 IO 副作用，便于单测与二次定制。
 */

export const FRAME_COUNT = 12;

/** 拆解包 schema（同时作为 prompt 里的示例结构）。 */
export const DECONSTRUCT_SCHEMA = {
  summary: '参考视频一句话总述',
  videoType: '推断类型：product_showcase | scene_seeding | brand_tonality | model_presentation | vlog | general',
  tone: {
    brandClaim: '',
    visualStyle: '',
    colorSystem: '',
    texture: '',
    character: '',
    music: '',
    negative: '',
  },
  timeline: {
    connection: '',
    rhythm: '',
    emotionCurve: '',
    cameraRule: '',
  },
  shots: [
    {
      shotNo: 1,
      duration: 4,
      purpose: '本镜叙事目的',
      tempo: 'slow|medium|fast',
      content: '本镜画面内容（主体/动作/场景）',
      camera: '运镜',
      lighting: '光线',
      transition: '转场',
    },
  ],
  style: { colorSystem: '', lighting: '', texture: '', character: '' },
  audio: { soundscape: '', music: '' },
  rhythm: { dominantTempo: 'slow|medium|fast', curve: '舒缓→渐强→收束' },
};

const SYSTEM_PROMPT = '你是一位资深商业短片导演。请把这段参考视频拆解为「拆解包」（L1 全片定调 + L2 时间轴 + L3 逐镜 + 风格 + 音频 + 节奏），供后续 AI 视频生成反推参考。只返回 JSON，不要解释，不要 markdown。';

/** 构造给模型的镜头时间线说明：有镜头边界则给边界，否则退化为均匀抽帧描述。 */
export function buildTimingLine({ shots = null, duration = null, frameCount = FRAME_COUNT } = {}) {
  if (shots && shots.length) {
    const ranges = shots
      .map((s) => `镜${s.shotNo} ${s.start.toFixed(1)}-${s.end.toFixed(1)}s`)
      .join('，');
    const durPart = duration && duration > 0 ? `；全片约 ${Math.round(duration)} 秒` : '';
    return `（本次按镜头边界抽帧，已检测到 ${shots.length} 个镜头：${ranges}${durPart}。请按镜头边界推断转场节奏与时长分布，各镜 duration 尽量贴近该分布，不确定的运镜/节奏标为中性。）`;
  }
  if (duration && duration > 0) {
    return `（本次按时间均匀抽取了 ${frameCount} 帧，覆盖全片约 ${Math.round(duration)} 秒、帧间约 ${(duration / frameCount).toFixed(1)} 秒；请据此推断转场节奏与时长分布，不确定的运镜/节奏标为中性。）`;
  }
  return `（本次抽取了 ${frameCount} 帧关键画面。）`;
}

/** 构建拆解 prompt（system + user 文本；图片由调用方拼装）。 */
export function buildPrompt({ shots = null, duration = null, frameCount = FRAME_COUNT } = {}) {
  return {
    system: SYSTEM_PROMPT,
    user: [
      '请按以下 JSON 结构拆解这段参考视频：',
      JSON.stringify(DECONSTRUCT_SCHEMA, null, 2),
      '要求：',
      '1. 视觉风格 / 色彩 / 质感要具体到材质、光、颗粒感，禁止「高级、简约」这类空词。',
      '2. 逐镜 shotNo 从 1 连续；duration 写数字秒，各镜时长总和尽量贴近实际视频时长。',
      '3. rhythm.dominantTempo 与各镜 tempo 保持一致；emotionCurve 与镜头一一对应。',
      '4. transition / camera / lighting 用可落地的大白话；content 用中文写成像可直接生图的画面描述。',
      buildTimingLine({ shots, duration, frameCount }),
    ].join('\n'),
  };
}

/** 解析模型返回的 JSON（容忍 ```json 围栏 / 首尾多余文本 / 尾逗号）。 */
export function parseJson(text) {
  if (!text) throw new Error('模型返回空内容');
  let s = String(text).trim();
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) s = fence[1].trim();
  const first = s.indexOf('{');
  const last = s.lastIndexOf('}');
  if (first !== -1 && last !== -1 && last > first) s = s.slice(first, last + 1);
  try { return JSON.parse(s); } catch { /* continue */ }
  try { return JSON.parse(s.replace(/,\s*([}\]])/g, '$1')); } catch { /* continue */ }
  throw new Error('模型返回的 JSON 无法解析');
}
