import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from './api'
import { useSession } from './session'
import { nativeNotify } from './bridge'
import type { Today, Medication, Insights, Notice, ElderCard, Flag, PlanMoment, PlanStats, Routine, AgentRun, AuditRow, Allergy, MedicalProfile, MedRecord, RecordType } from './types'

export function useElderQuery<T>(key: string, path: string, opts: { refetchInterval?: number; enabled?: boolean } = {}) {
  const { elderId } = useSession()
  return useQuery({
    queryKey: [key, elderId],
    queryFn: () => api<T>(path, { elderId }),
    enabled: Boolean(elderId) && (opts.enabled ?? true),
    refetchInterval: opts.refetchInterval,
  })
}

export const useToday = () => useElderQuery<Today>('today', '/doses/today', { refetchInterval: 30_000 })
export const useMeds = () => useElderQuery<{ medications: Medication[] }>('meds', '/medications')
export const useSchedule = () => useElderQuery<{ routine: Routine; moments: PlanMoment[]; stats: PlanStats; flags: Flag[]; rulebook: { version: string; note: string } }>('schedule', '/schedule')
export const useInsights = (days = 7) => useElderQuery<Insights>(`insights-${days}`, `/insights?days=${days}`)
export type RunTab = 'approved' | 'pending' | 'rejected' | 'other'
export type RunCounts = Record<RunTab, number>
export function useRuns(status: RunTab) {
  const { elderId } = useSession()
  return useQuery({
    queryKey: ['runs', elderId, status],
    queryFn: () => api<{ runs: AgentRun[]; counts: RunCounts }>(`/agent/runs?status=${status}`, { elderId }),
    enabled: Boolean(elderId),
    placeholderData: (prev) => prev && { ...prev, runs: [] },
  })
}
export const useAudit = () => useElderQuery<{ rows: AuditRow[] }>('audit', '/audit')

export const useNotices = () => useQuery({ queryKey: ['notices'], queryFn: () => api<{ notifications: Notice[]; unread: number }>('/notifications'), refetchInterval: 20_000 })
export const useElders = (enabled: boolean) => useQuery({ queryKey: ['elders'], queryFn: () => api<{ elders: ElderCard[] }>('/care/elders'), enabled, refetchInterval: 30_000 })

/** Invalidate everything that depends on doses/medicines, and tell the phone to re-schedule reminders. */
export function useRefreshAll() {
  const qc = useQueryClient()
  return () => {
    for (const k of ['today', 'meds', 'schedule', 'insights-7', 'insights-30', 'runs', 'audit', 'elders', 'notices', 'medprofile', 'allergies']) qc.invalidateQueries({ queryKey: [k] })
    nativeNotify({ type: 'reminders.sync' })
  }
}

export function useTake() {
  const { elderId } = useSession()
  const refresh = useRefreshAll()
  return useMutation({
    mutationFn: (v: { doseId?: string; date?: string; time?: string }) =>
      v.doseId ? api(`/doses/${v.doseId}/taken`, { body: { source: 'web' }, elderId }) : api('/doses/moment-taken', { body: { date: v.date, time: v.time }, elderId }),
    onSuccess: refresh,
  })
}

// ---------- medical history ----------
export const useAllergies = () => useElderQuery<{ allergies: Allergy[] }>('allergies', '/allergies')
export const useMedicalProfile = () => useElderQuery<MedicalProfile>('medprofile', '/medical-profile')
export type RecordFilters = { q?: string; hospital?: string; type?: RecordType | ''; from?: string; to?: string; diagnosis?: string; medicine?: string }
export function useRecords(f: RecordFilters) {
  const { elderId } = useSession()
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v) as [string, string][]).toString()
  return useQuery({
    queryKey: ['records', elderId, qs],
    queryFn: () => api<{ records: MedRecord[]; total: number; facets: { hospitals: string[]; types: Record<RecordType, number> } }>(`/records${qs ? '?' + qs : ''}`, { elderId }),
    enabled: Boolean(elderId),
    placeholderData: (prev) => prev,
  })
}
/** After any medical-history change. */
export function useRefreshHistory() {
  const qc = useQueryClient()
  return () => { for (const k of ['allergies', 'medprofile', 'records', 'audit', 'elders', 'meds']) qc.invalidateQueries({ queryKey: [k] }) }
}
