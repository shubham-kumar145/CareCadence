export type Role = 'elder' | 'caregiver' | 'doctor'
export interface Routine { wake: string; breakfast: string; lunch: string; dinner: string; sleep: string }
export interface User {
  id: string; name: string; email: string; phone?: string; role: Role; age?: number; timezone: string
  routine: Routine; conditions: string; allergies: string[]
  doctor?: { name?: string; phone?: string }; emergencyContact?: { name?: string; phone?: string }
}
export interface CircleMember { elderId?: string; caregiverId?: string; name: string; email?: string; phone?: string; role: string; canEdit?: boolean }
export type DoseStatus = 'due' | 'snoozed' | 'taken' | 'missed' | 'skipped'
export interface Dose {
  id: string; medicationId: string; name: string; strength: string; foodRule: string; critical: boolean
  status: DoseStatus; takenAt?: string; dueAt: string; ladderLevel: number; lateCorrected?: boolean
}
export interface Moment {
  key: string; label: string; date: string; time: string; timeLabel: string; dueAt: string
  status: 'taken' | 'missed' | 'late' | 'upcoming'; doses: Dose[]
}
export interface Today { elder: { id: string; name: string }; date: string; now: string; moments: Moment[]; progress: { total: number; taken: number; missed: number } }
export interface Refill { perDay: number; onHand?: number; daysLeft: number | null; runOut: string | null; reorderBy: string | null; status: 'OK' | 'Soon' | 'Reorder now' | 'As needed' }
export interface Medication {
  id: string; name: string; strength: string; frequency: string; foodRule: string; critical: boolean; onHand: number
  leadDays: number; safetyDays: number; condition: string; notes: string; times: Record<string, string>
  group: string; ingredient: string | null; refill: Refill
}
export interface Flag { type: string; level: string; who: string; title: string; message: string; medicines: string[]; rulebook: string }
export interface PlanDose { medicationId: string; name: string; strength: string; foodRule: string; critical: boolean; idealTime: string; moveMin: number; why: string }
export interface PlanMoment { key: string; label: string; time: string; timeLabel: string; critical: boolean; doses: PlanDose[] }
export interface PlanStats { doses: number; moments: number; reductionPct: number; maxMoveMin: number }
export interface AgentRun {
  _id: string; request: string; channel: string; intent: string
  status: 'pending' | 'approved' | 'rejected' | 'refused' | 'answered'
  steps: { name: string; detail?: Record<string, unknown>; at: string }[]
  toolCalls: { tool: string; ms: number }[]
  proposal?: {
    kind: string; moments?: PlanMoment[]; stats?: PlanStats; flags?: Flag[]; tips?: { medicine: string; tip: string }[]
    refills?: (Refill & { name: string })[]; rulebook?: { version: string; note: string }
    change?: { name: string; slot: string; from: string; to: string; critical: boolean }
    form?: Partial<Medication> & { known?: boolean }
    today?: Today
  }
  actions: { type: string }[]
  summary: string; wordingBy: string; createdAt: string
  createdBy?: { name: string }; decidedBy?: { name: string }; decidedAt?: string
}
export interface Adherence { due: number; taken: number; onTime: number; dar: number; otr: number; missesInRow: number; delaySpread: number; ars: number; level: 'Low' | 'Watch' | 'High'; components: { lateness: number; misses: number; irregular: number }; reasons: string[] }
export interface Insights {
  days: number; from: string; to: string; adherence: Adherence
  series: { date: string; due: number; taken: number; onTime: number; missed: number }[]
  refills: (Refill & { id: string; name: string; strength: string })[]
  moments: { label: string; otr: number; dar: number; due: number }[]
}
export interface ElderCard {
  elderId: string; name: string; age?: number; role: string; canEdit: boolean
  progress: { total: number; taken: number; missed: number }
  next: { label: string; timeLabel: string; status: string } | null
  risk: { ars: number; level: 'Low' | 'Watch' | 'High'; reasons: string[] }
  lowStock: number; unread: number
  allergies: { medicine: string; severity: Severity; reaction: string }[]
}
export interface Notice { _id: string; type: string; title: string; body: string; read: boolean; createdAt: string; elderId?: { _id: string; name: string } }
export interface AuditRow { seq: number; actorName: string; action: string; data: Record<string, unknown>; at: string; hash: string; prevHash: string }

// ---------- medical history ----------
export type Severity = 'mild' | 'moderate' | 'severe' | 'life-threatening' | 'unknown'
export interface Allergy {
  id: string; medicine: string; ingredient: string; reaction: string; severity: Severity; identifiedOn: string | null
  notes: string; status: 'active' | 'resolved'; createdAt: string; updatedAt: string
  createdBy: { name: string; role: Role } | null; updatedBy: { name: string; role: Role } | null
}
export interface AllergyMatch { id: string; medicine: string; severity: Severity; reaction: string; status: 'active' | 'resolved'; why: string; prescribed?: string }
export type RecordType = 'visit' | 'prescription' | 'lab_report' | 'diagnostic_report' | 'discharge_summary' | 'receipt' | 'other'
export interface RecordFile { id: string; name: string; mime: string; size: number; uploadedAt: string }
export interface MedRecord {
  id: string; type: RecordType; title: string; hospital: string; doctorName: string; visitDate: string
  reason: string; diagnosis: string; treatment: string; notes: string; medicines: string[]; files: RecordFile[]
  createdAt: string; updatedAt: string; createdBy: { name: string; role: Role } | null
}
export interface MedicalProfile {
  patient: { id: string; name: string; age?: number; phone?: string; email: string; conditions: string; doctor?: { name?: string; phone?: string }; emergencyContact?: { name?: string; phone?: string } }
  allergies: Allergy[]
  medicines: { current: MedLine[]; past: MedLine[] }
  diagnoses: { text: string; date: string; hospital: string; recordId: string }[]
  treatments: { text: string; date: string; hospital: string; recordId: string }[]
  hospitals: { name: string; visits: number; lastVisit: string; doctors: string[] }[]
  recent: MedRecord[]
  counts: { records: number; documents: number; hospitals: number; activeAllergies: number }
  viewer: { role: 'patient' | Role }
}
export interface MedLine { id: string; name: string; strength: string; frequency: string; condition: string; since: string; stoppedAt: string | null }
