/**
 * 最小 Web 上传 demo：
 *   1. 上传视频 → 内存缓存
 *   2. 调 video-deconstruct 拆解
 *   3. 返回拆解包 JSON
 *
 * 运行：
 *   cd video-deconstruct/demo/web
 *   npm install
 *   OPENAI_API_KEY=sk-xxx node server.js
 *   打开 http://localhost:3000
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import multer from 'multer';
import OpenAI from 'openai';

import { deconstructVideo, setLogger } from '../../src/index.js';
import { createOpenAIProvider } from '../../src/providers/openai.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 60 * 1024 * 1024 },
});

setLogger(console);

const client = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
  baseURL: process.env.OPENAI_BASE_URL,
});
const llm = createOpenAIProvider({ client, model: process.env.VD_OPENAI_MODEL || 'gpt-4o' });

app.use(express.static(__dirname));

app.post('/api/deconstruct', upload.single('video'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ success: false, msg: '请上传视频' });
  }
  if (!req.file.mimetype.startsWith('video/')) {
    return res.status(400).json({ success: false, msg: '仅支持视频文件' });
  }
  try {
    const { analysis, videoMeta } = await deconstructVideo(req.file.buffer, { llm });
    res.json({ success: true, analysis, videoMeta });
  } catch (err) {
    res.status(500).json({ success: false, msg: err.message || '拆解失败' });
  }
});

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`demo 运行于 http://localhost:${port}`));
