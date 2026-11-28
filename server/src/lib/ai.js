// One place for every AI call. Gemini is tried first; if it is busy, slow, fails, or its answer is
// rejected by a safety guard, Groq is tried next. If neither works, callers fall back to plain rules.
// The AI never decides anything here: it writes words, turns speech into text, or reads a photo.
import { config } from './core.js';

const GEMINI = 'https://generativelanguage.googleapis.com/v1beta/models';
const GROQ = 'https://api.groq.com/openai/v1';

export const aiProviders = () => [config.geminiKey && 'Gemini', config.groqKey && 'Groq'].filter(Boolean);
export const hasAI = () => aiProviders().length > 0;

async function gemini({ system, parts, maxTokens, temperature, timeout, json }) {
  const r = await fetch(`${GEMINI}/${config.geminiModel}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': config.geminiKey },
    body: JSON.stringify({
      ...(system && { systemInstruction: { parts: [{ text: system }] } }),
      contents: [{ role: 'user', parts }],
      generationConfig: { temperature, maxOutputTokens: maxTokens, ...(json && { responseMimeType: 'application/json' }) },
    }),
    signal: AbortSignal.timeout(timeout),
  });
  if (!r.ok) throw new Error(`Gemini ${r.status}`);
  const j = await r.json();
  return (j.candidates?.[0]?.content?.parts?.map((p) => p.text).join('') || '').trim();
}

async function groqChat({ system, content, model, maxTokens, temperature, timeout }) {
  const r = await fetch(`${GROQ}/chat/completions`, {
    method: 'POST',
    headers: { authorization: `Bearer ${config.groqKey}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      model,
      messages: [...(system ? [{ role: 'system', content: system }] : []), { role: 'user', content }],
      temperature,
      max_tokens: maxTokens,
      ...(model.startsWith('openai/gpt-oss') && { reasoning_effort: 'low' }),
    }),
    signal: AbortSignal.timeout(timeout),
  });
  if (!r.ok) throw new Error(`Groq ${r.status}`);
  const j = await r.json();
  // some models think aloud in <think> tags; only the answer is wanted
  return (j.choices?.[0]?.message?.content || '').replace(/<think>[\s\S]*?<\/think>/g, '').trim();
}

async function firstGood(label, tries, accept) {
  for (const [by, run] of tries) {
    try {
      const text = await run();
      if (text && accept(text)) return { text, by };
      console.warn(`${label}: ${by} answer rejected`);
    } catch (e) {
      console.warn(`${label}: ${by} failed (${e.message})`);
    }
  }
  return null;
}

/** Words for people. accept() is the caller's safety guard: a rejected answer moves on to the next provider. */
export function aiText({ label, system, prompt, maxTokens = 400, temperature = 0.3, accept = () => true }) {
  const tries = [];
  if (config.geminiKey) tries.push(['gemini', () => gemini({ system, parts: [{ text: prompt }], maxTokens, temperature, timeout: 9000 })]);
  // the Groq text model reasons before it answers, so it gets extra room for that
  if (config.groqKey) tries.push(['groq', () => groqChat({ system, content: prompt, model: config.groqTextModel, maxTokens: maxTokens + 1200, temperature, timeout: 15000 })]);
  return firstGood(label, tries, accept);
}

/** Read an image (a prescription or medicine strip). Returns the model's text, which the caller parses. */
export function aiVision({ label, prompt, imageBase64, mimeType }) {
  const tries = [];
  if (config.geminiKey) tries.push(['gemini', () => gemini({ parts: [{ text: prompt }, { inlineData: { mimeType, data: imageBase64 } }], maxTokens: 1500, temperature: 0, timeout: 30000, json: true })]);
  if (config.groqKey) tries.push(['groq', () => groqChat({ content: [{ type: 'text', text: prompt }, { type: 'image_url', image_url: { url: `data:${mimeType};base64,${imageBase64}` } }], model: config.groqVisionModel, maxTokens: 3000, temperature: 0, timeout: 45000 })]);
  return firstGood(label, tries, () => true);
}

/** Speech to text: Gemini, then Groq Whisper. */
export function aiTranscribe({ audioBase64, mimeType, prompt }) {
  const tries = [];
  if (config.geminiKey) tries.push(['gemini', () => gemini({ parts: [{ text: prompt }, { inlineData: { mimeType, data: audioBase64 } }], maxTokens: 200, temperature: 0, timeout: 15000 })]);
  if (config.groqKey) {
    tries.push(['groq', async () => {
      const form = new FormData();
      form.append('file', new Blob([Buffer.from(audioBase64, 'base64')], { type: mimeType }), 'voice.wav');
      form.append('model', config.groqSpeechModel);
      form.append('response_format', 'json');
      form.append('prompt', 'Medicines, tablets, morning, bedtime. English, Hindi or Hinglish.');
      const r = await fetch(`${GROQ}/audio/transcriptions`, { method: 'POST', headers: { authorization: `Bearer ${config.groqKey}` }, body: form, signal: AbortSignal.timeout(20000) });
      if (!r.ok) throw new Error(`Groq ${r.status}`);
      return ((await r.json()).text || '').trim();
    }]);
  }
  return firstGood('transcribe', tries, () => true);
}

/** Pull the first JSON object or array out of a model's reply (some wrap it in prose or code fences). */
export function parseJsonReply(text) {
  const t = String(text || '').replace(/```(?:json)?/g, '');
  const start = t.search(/[[{]/);
  if (start < 0) return null;
  for (let end = t.length; end > start; end--) {
    if (t[end - 1] !== '}' && t[end - 1] !== ']') continue;
    try { return JSON.parse(t.slice(start, end)); } catch { /* keep trimming */ }
  }
  return null;
}
