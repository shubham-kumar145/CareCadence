import { isNative, nativeNotify, nativeRequest } from './bridge'
import { api } from './api'

/** Read text aloud: native text-to-speech in the app, browser speech on the web. */
export function speak(text: string) {
  if (isNative()) return nativeNotify({ type: 'speak', text })
  if ('speechSynthesis' in window) {
    window.speechSynthesis.cancel()
    const u = new SpeechSynthesisUtterance(text)
    u.rate = 0.92
    u.lang = 'en-IN'
    window.speechSynthesis.speak(u)
  }
}

type SR = { lang: string; interimResults: boolean; maxAlternatives: number; start: () => void; stop: () => void; onresult: ((e: { results: { 0: { transcript: string } }[] }) => void) | null; onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null }
type SRCtor = new () => SR

const browserSR = (): SRCtor | undefined => {
  const W = window as unknown as { SpeechRecognition?: SRCtor; webkitSpeechRecognition?: SRCtor; navigator: { brave?: unknown } }
  // Brave ships the API but blocks the speech service behind it, so it always fails there.
  if (W.navigator.brave) return undefined
  return W.SpeechRecognition || W.webkitSpeechRecognition
}
const canRecord = () => Boolean(typeof navigator.mediaDevices?.getUserMedia === 'function' && (window.AudioContext || (window as unknown as { webkitAudioContext?: unknown }).webkitAudioContext))

// Set when the browser's speech service fails (offline service, blocked, etc.): use recording from then on.
let srBroken = false

export const canListen = () => isNative() || Boolean(browserSR()) || canRecord()

/** Listen once and return the words. Phone app: native recognition. Browser: built-in recognition, else record + server transcription. */
export function listenOnce(): Promise<string> {
  if (isNative()) return nativeRequest<{ text: string }>({ type: 'voice.listen' }, 30000).then((r) => r.text || '')
  const Ctor = browserSR()
  if (Ctor && !srBroken) {
    return listenWithBrowser(Ctor).catch((e: Error & { service?: boolean }) => {
      if (e.service && canRecord()) { srBroken = true; return recordAndTranscribe() }
      throw e
    })
  }
  if (canRecord()) return recordAndTranscribe()
  return Promise.reject(new Error('Voice is not supported in this browser. Please type instead.'))
}

function listenWithBrowser(Ctor: SRCtor): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new Ctor()
    r.lang = 'en-IN'; r.interimResults = false; r.maxAlternatives = 1
    let done = false
    r.onresult = (e) => { done = true; resolve(e.results[0][0].transcript) }
    r.onerror = (e) => {
      done = true
      if (e.error === 'not-allowed') return reject(new Error('Please allow the microphone.'))
      const err = new Error('Could not hear you. Please try again.') as Error & { service?: boolean }
      err.service = e.error === 'network' || e.error === 'service-not-allowed' || e.error === 'language-not-supported'
      reject(err)
    }
    r.onend = () => { if (!done) reject(new Error('Could not hear you. Please try again.')) }
    r.start()
  })
}

// ---------- record from the mic, stop on silence, send WAV to the server ----------

const RATE = 16000          // speech needs no more; keeps the upload small
const MAX_MS = 12000        // hard stop
const NO_SPEECH_MS = 6000   // nobody spoke
const SILENCE_MS = 1300     // pause after speaking = done

async function recordAndTranscribe(): Promise<string> {
  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } })
  } catch (e) {
    const name = (e as DOMException).name
    throw new Error(name === 'NotAllowedError' || name === 'SecurityError' ? 'Please allow the microphone.' : 'No microphone found.')
  }
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
  const ctx = new AC()
  const source = ctx.createMediaStreamSource(stream)
  const node = ctx.createScriptProcessor(4096, 1, 1)
  const chunks: Float32Array[] = []

  const samples = await new Promise<Float32Array>((resolve) => {
    const start = performance.now()
    let spoke = false
    let lastLoud = start
    let noise = 0.01 // adapts to the room
    node.onaudioprocess = (ev) => {
      const data = ev.inputBuffer.getChannelData(0)
      chunks.push(new Float32Array(data))
      let sum = 0
      for (let i = 0; i < data.length; i++) sum += data[i] * data[i]
      const rms = Math.sqrt(sum / data.length)
      const now = performance.now()
      if (!spoke && now - start < 500) noise = Math.max(noise, rms) // first half-second sets the noise floor
      if (rms > Math.max(0.02, noise * 2.5)) { spoke = true; lastLoud = now }
      const elapsed = now - start
      if (elapsed > MAX_MS || (!spoke && elapsed > NO_SPEECH_MS) || (spoke && now - lastLoud > SILENCE_MS)) {
        node.onaudioprocess = null
        const all = new Float32Array(chunks.reduce((n, c) => n + c.length, 0))
        let o = 0
        for (const c of chunks) { all.set(c, o); o += c.length }
        resolve(spoke ? all : new Float32Array(0))
      }
    }
    source.connect(node)
    node.connect(ctx.destination)
  }).finally(() => {
    source.disconnect(); node.disconnect()
    stream.getTracks().forEach((t) => t.stop())
    void ctx.close()
  })

  if (!samples.length) throw new Error('Could not hear you. Please try again.')
  const wav = toWav(downsample(samples, ctx.sampleRate, RATE), RATE)
  const { text } = await api<{ text: string }>('/assist/transcribe', { body: { audio: toBase64(wav), mimeType: 'audio/wav' } })
  if (!text) throw new Error('Could not hear you. Please try again.')
  return text
}

function downsample(input: Float32Array, from: number, to: number): Float32Array {
  if (from <= to) return input
  const ratio = from / to
  const out = new Float32Array(Math.floor(input.length / ratio))
  for (let i = 0; i < out.length; i++) {
    const s = Math.floor(i * ratio), e = Math.min(input.length, Math.floor((i + 1) * ratio))
    let sum = 0
    for (let j = s; j < e; j++) sum += input[j]
    out[i] = sum / Math.max(1, e - s)
  }
  return out
}

function toWav(samples: Float32Array, rate: number): Uint8Array {
  const buf = new ArrayBuffer(44 + samples.length * 2)
  const v = new DataView(buf)
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)) }
  str(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); str(8, 'WAVE')
  str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true)
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true)
  str(36, 'data'); v.setUint32(40, samples.length * 2, true)
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]))
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true)
  }
  return new Uint8Array(buf)
}

function toBase64(bytes: Uint8Array): string {
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin)
}
