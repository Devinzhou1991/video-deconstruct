/**
 * 示例：使用 OpenAI 兼容接口拆解视频。
 *
 * 运行前：
 *   npm install openai
 *   export OPENAI_API_KEY=sk-xxx
 *   node examples/openai.js ./path/to/video.mp4
 */
import fs from 'node:fs';
import OpenAI from 'openai';

import { deconstructVideo } from '../src/index.js';
import { createOpenAIProvider } from '../src/providers/openai.js';

const videoPath = process.argv[2];
if (!videoPath) {
  console.error('用法：node examples/openai.js <video.mp4>');
  process.exit(1);
}

const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
const llm = createOpenAIProvider({
  client,
  model: process.env.VD_OPENAI_MODEL || 'gpt-4o',
});

const buffer = fs.readFileSync(videoPath);
console.log('开始拆解（抽帧 + 看图）…');
const { analysis, videoMeta } = await deconstructVideo(buffer, { llm });

console.log('\n=== 拆解包 ===');
console.log(JSON.stringify({ analysis, videoMeta }, null, 2));
