import { createContext, useContext, useMemo, useState, type ReactNode } from 'react'
import { ActivityIndicator, Pressable, Text, useColorScheme, View, type PressableProps, type TextProps, type ViewStyle, type StyleProp } from 'react-native'
import { light, dark, font, type Palette } from './theme'
import { kvGet, kvSet } from './db'

export interface Prefs { theme: 'light' | 'dark' | 'system'; textScale: number; contrast: 'normal' | 'high'; unlockOnOpen: boolean }
const DEFAULTS: Prefs = { theme: 'light', textScale: 1.1, contrast: 'normal', unlockOnOpen: false }

interface Ctx { p: Palette; prefs: Prefs; setPrefs: (x: Partial<Prefs>) => void; mode: 'light' | 'dark' }
const C = createContext<Ctx>({ p: light, prefs: DEFAULTS, setPrefs: () => {}, mode: 'light' })

export function PrefsProvider({ children }: { children: ReactNode }) {
  const sys = useColorScheme()
  const [prefs, set] = useState<Prefs>(() => ({ ...DEFAULTS, ...kvGet<Partial<Prefs>>('prefs', {}) }))
  const mode: 'light' | 'dark' = prefs.theme === 'system' ? (sys === 'dark' ? 'dark' : 'light') : prefs.theme
  const value = useMemo<Ctx>(() => {
    let p = mode === 'dark' ? dark : light
    if (prefs.contrast === 'high') p = { ...p, inkSoft: p.ink, line: p.ink }
    return { p, prefs, mode, setPrefs: (x) => set((old) => { const n = { ...old, ...x }; kvSet('prefs', n); return n }) }
  }, [prefs, mode])
  return <C.Provider value={value}>{children}</C.Provider>
}
export const usePrefs = () => useContext(C)

export function T({ bold, size = 17, color, style, ...rest }: TextProps & { bold?: boolean; size?: number; color?: string }) {
  const { p, prefs } = usePrefs()
  return <Text maxFontSizeMultiplier={1.6} {...rest} style={[{ fontFamily: bold ? font.bold : font.regular, fontSize: size * prefs.textScale, lineHeight: size * prefs.textScale * 1.35, color: color || p.ink }, style]} />
}

type Kind = 'primary' | 'quiet' | 'taken' | 'danger'
export function Btn({ title, kind = 'primary', big, busy, icon, style, ...rest }: PressableProps & { title: string; kind?: Kind; big?: boolean; busy?: boolean; icon?: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { p } = usePrefs()
  const bg = { primary: p.indigo, quiet: p.surface, taken: p.taken, danger: p.missed }[kind]
  const fg = kind === 'quiet' ? p.ink : p.paper
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={title} disabled={busy || rest.disabled} {...rest}
      style={({ pressed }) => [{ minHeight: big ? 64 : 52, borderRadius: 16, paddingHorizontal: 20, backgroundColor: bg, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 10, opacity: pressed || rest.disabled ? 0.75 : 1, borderWidth: kind === 'quiet' ? 2 : 0, borderColor: p.line }, style]}>
      {busy ? <ActivityIndicator color={fg} /> : icon}
      <T bold size={big ? 20 : 17} color={fg}>{title}</T>
    </Pressable>
  )
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { p } = usePrefs()
  return <View style={[{ backgroundColor: p.surface, borderRadius: 24, borderWidth: 2, borderColor: p.line, overflow: 'hidden' }, style]}>{children}</View>
}

export function Segmented<V extends string | number>({ value, options, onChange }: { value: V; options: [V, string][]; onChange: (v: V) => void }) {
  const { p } = usePrefs()
  return (
    <View style={{ flexDirection: 'row', backgroundColor: p.line, borderRadius: 16, padding: 4 }}>
      {options.map(([v, label]) => (
        <Pressable key={String(v)} onPress={() => onChange(v)} accessibilityRole="button" accessibilityState={{ selected: value === v }}
          style={{ flex: 1, minHeight: 46, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: value === v ? p.surface : 'transparent' }}>
          <T bold color={value === v ? p.ink : p.inkSoft}>{label}</T>
        </Pressable>
      ))}
    </View>
  )
}
