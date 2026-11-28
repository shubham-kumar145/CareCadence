import { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router'
import { useSession } from './lib/session'
import { Shell } from './components/Shell'
import { Spinner } from './components/ui'
import Auth from './pages/Auth'
import Today from './pages/Today'
import CaregiverHome from './pages/CaregiverHome'
import Medicines from './pages/Medicines'
import Assistant from './pages/Assistant'
import Plan from './pages/Plan'
import Alerts from './pages/Alerts'
import Log from './pages/Log'
import Settings from './pages/Settings'
import MedicalHistory from './pages/MedicalHistory'

// Charts are the heaviest part, so they load only when opened.
const Insights = lazy(() => import('./pages/Insights'))

export default function App() {
  const { user, loading } = useSession()
  if (loading) return <div className="mx-auto max-w-md px-6"><Spinner label="Opening CareCadence" /></div>
  if (!user) return <Auth />
  const caregiver = user.role !== 'elder' // caregivers and doctors start on their list of people
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<Shell />}>
          <Route index element={caregiver ? <CaregiverHome /> : <Today />} />
          <Route path="today" element={<Today />} />
          <Route path="medicines" element={<Medicines />} />
          <Route path="assistant" element={<Assistant />} />
          <Route path="plan" element={<Plan />} />
          <Route path="insights" element={<Suspense fallback={<Spinner />}><Insights /></Suspense>} />
          <Route path="alerts" element={<Alerts />} />
          <Route path="log" element={<Log />} />
          <Route path="settings" element={<Settings />} />
          <Route path="history" element={<MedicalHistory />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}
