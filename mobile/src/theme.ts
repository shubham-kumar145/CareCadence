// Same tokens as the web app: soft sage paper, deep green for actions ("indigo" = primary), moments tinted by time of day.
export type Palette = typeof light

export const light = {
  paper: '#F3F7F1', surface: '#FFFFFF', ink: '#1C2B23', inkSoft: '#4A5B51', line: '#D9E4D6',
  indigo: '#1E6B4E', onIndigo: '#FFFFFF',
  taken: '#2F855A', takenSoft: '#DDF2E3', missed: '#B3261E', missedSoft: '#FBE5E1', late: '#8A5A00', lateSoft: '#FFF0CF',
  dawn: '#FFE6CF', dawnInk: '#8C3D0F', day: '#FFF2B3', dayInk: '#6B5200', dusk: '#E6E1F7', duskInk: '#4A3B8F', night: '#1F4D3F', nightInk: '#FFFFFF',
  sun: '#F2A541',
}
export const dark: Palette = {
  paper: '#0D1813', surface: '#15241C', ink: '#EAF4EE', inkSoft: '#B0C7BA', line: '#29402F',
  indigo: '#7FD4A8', onIndigo: '#0D1813',
  taken: '#6BD69E', takenSoft: '#123A26', missed: '#FF9C8F', missedSoft: '#45201D', late: '#FFCC66', lateSoft: '#3D2F0E',
  dawn: '#4A2D1C', dawnInk: '#FFD2AE', day: '#3F3814', dayInk: '#FFE98A', dusk: '#2D2758', duskInk: '#D8D0FF', night: '#0A1410', nightInk: '#E3F2EA',
  sun: '#F2A541',
}

export const font = { regular: 'AtkinsonHyperlegible_400Regular', bold: 'AtkinsonHyperlegible_700Bold' }

export type Tone = 'dawn' | 'day' | 'dusk' | 'night'
export function toneFor(time: string, label = ''): Tone {
  if (/bedtime/i.test(label)) return 'night'
  const [h, m] = time.split(':').map(Number)
  const t = h * 60 + m
  return t < 660 ? 'dawn' : t < 960 ? 'day' : t < 1260 ? 'dusk' : 'night'
}
export const toneColors = (p: Palette, t: Tone) => ({ bg: p[t], fg: p[`${t}Ink` as const] })
