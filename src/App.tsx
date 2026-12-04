import { useState } from 'react'
import { AppShell } from './ui/AppShell'
import { HomeScreen } from './ui/HomeScreen'
import { createProject, loadProjects, saveProjects } from './projects'
import type { Project } from './types'

export default function App() {
  const [projects, setProjects] = useState<Project[]>(() => loadProjects())
  const [activeId, setActiveId] = useState<string | null>(null)
  const active = projects.find((project) => project.id === activeId) ?? null

  const startProject = () => {
    const project = createProject(projects)
    const next = [project, ...projects]
    setProjects(next)
    saveProjects(next)
    setActiveId(project.id)
  }

  if (!active) {
    return <HomeScreen projects={projects} onNew={startProject} onOpen={(project) => setActiveId(project.id)} />
  }

  return <AppShell project={active} onBack={() => setActiveId(null)} />
}
