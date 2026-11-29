import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { LabProvider } from './context/LabContext'
import { Layout } from './components/Layout'
import { WorkspacePage } from './pages/WorkspacePage'
import { DiscoveryPage } from './pages/DiscoveryPage'
import { ProjectsPage } from './pages/ProjectsPage'
import { ProjectWorkbenchPage } from './pages/ProjectWorkbenchPage'
import { ReviewsPage } from './pages/ReviewsPage'
import { InputsPage } from './pages/InputsPage'
import { RunsPage } from './pages/RunsPage'
import { ActivityPage } from './pages/ActivityPage'
import { SettingsPage } from './pages/SettingsPage'

export function App() {
  return (
    <LabProvider>
      <BrowserRouter>
        <Layout>
          <Routes>
            <Route path="/" element={<WorkspacePage />} />
            <Route path="/discover" element={<DiscoveryPage />} />
            <Route path="/projects" element={<ProjectsPage />} />
            <Route path="/projects/:projectId/*" element={<ProjectWorkbenchPage />} />
            <Route path="/reviews" element={<ReviewsPage />} />
            <Route path="/inputs" element={<InputsPage />} />
            <Route path="/runs" element={<RunsPage />} />
            <Route path="/activity" element={<ActivityPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Layout>
      </BrowserRouter>
    </LabProvider>
  )
}

export default App
