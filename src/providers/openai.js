/**
 * OpenAI 兼容 provider 工厂。
 *
 * 通过标准 OpenAI Chat Completions 接口调用视觉模型。
 * 兼容任意 OpenAI 兼容网关（OpenAI、DeepSeek、通义、Kimi、本地 vLLM/Ollama 等），
 * 只需提供 baseURL / apiKey / model。
 */
export function createOpenAIProvider({ client, model = process.env.VD_OPENAI_MODEL || 'gpt-4o' } = {}) {
  if (!client) {
    throw new Error('createOpenAIProvider 需要传入 OpenAI 客户端实例（openai 包的 `new OpenAI({...})`）');
  }
  return async function llm({ system, user, images, maxTokens = 4000 }) {
    const content = [
      { type: 'text', text: user },
      ...images.map((b64) => ({
        type: 'image_url',
        image_url: { url: `data:image/jpeg;base64,${b64}` },
      })),
    ];
    const resp = await client.chat.completions.create({
      model,
      max_tokens: maxTokens,
      temperature: 1,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content },
      ],
    });
    return resp?.choices?.[0]?.message?.content || '';
  };
}

export default createOpenAIProvider;
