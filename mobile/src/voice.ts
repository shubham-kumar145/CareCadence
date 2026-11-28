// Voice input with the phone's speech recognition (expo-speech-recognition).
// It is a native module, so it needs a development build or the APK. In Expo Go we load it
// lazily and show a friendly message instead of crashing.
type Mod = typeof import('expo-speech-recognition')['ExpoSpeechRecognitionModule']

let mod: Mod | null | undefined
function getModule(): Mod | null {
  if (mod !== undefined) return mod
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    mod = require('expo-speech-recognition').ExpoSpeechRecognitionModule as Mod
  } catch { mod = null }
  return mod
}

/** Listen once and return the words. */
export async function listenOnce(lang = 'en-IN'): Promise<string> {
  const M = getModule()
  if (!M) throw new Error('Voice needs the installed app (APK). In Expo Go, please type instead.')
  const perm = await M.requestPermissionsAsync()
  if (!perm.granted) throw new Error('Please allow the microphone to use voice.')
  return new Promise((resolve, reject) => {
    let last = ''
    let done = false
    const subs: { remove: () => void }[] = []
    const finish = (fn: () => void) => { if (done) return; done = true; subs.forEach((s) => s.remove()); fn() }
    subs.push(M.addListener('result', (e) => {
      last = e.results[0]?.transcript || last
      if (e.isFinal) finish(() => resolve(last))
    }))
    subs.push(M.addListener('error', (e) => finish(() => reject(new Error(e.error === 'no-speech' ? 'I did not hear anything. Please try again.' : 'Could not hear you. Please try again.')))))
    subs.push(M.addListener('end', () => finish(() => (last ? resolve(last) : reject(new Error('I did not hear anything. Please try again.'))))))
    M.start({ lang, interimResults: true, continuous: false, maxAlternatives: 1 })
    setTimeout(() => { if (!done) M.stop() }, 12000)
  })
}
