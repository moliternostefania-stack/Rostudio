import { useEffect, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import { App as DeviceApp } from '@capacitor/app'
import { AppShell } from './ui/AppShell'
import { HomeScreen } from './ui/HomeScreen'
import { createProject, loadProjects, saveProjects } from './projects'
import type { Project, TemplateId } from './types'

export default function App() {
  const [projects, setProjects] = useState<Project[]>(() => loadProjects())
  const [activeId, setActiveId] = useState<string | null>(null)
  const active = projects.find((project) => project.id === activeId) ?? null

  // On the places list there is nowhere left to go, so back leaves the app.
  useEffect(() => {
    if (active || !Capacitor.isNativePlatform()) return
    let remove: (() => void) | undefined
    void DeviceApp.addListener('backButton', () => {
      void DeviceApp.exitApp()
    }).then((listener) => {
      remove = () => void listener.remove()
    })
    return () => remove?.()
  }, [active])

  const startProject = (template: TemplateId) => {
    const project = createProject(projects, template)
    const next = [project, ...projects]
    setProjects(next)
    saveProjects(next)
    setActiveId(project.id)
  }

  const updateProject = (next: Project) => {
    const list = projects.map((project) => (project.id === next.id ? next : project))
    setProjects(list)
    saveProjects(list)
  }

  if (!active) {
    return (
      <HomeScreen
        projects={projects}
        onNew={startProject}
        onOpen={(project) => setActiveId(project.id)}
      />
    )
  }

  return (
    <AppShell
      key={active.id}
      project={active}
      onBack={() => setActiveId(null)}
      onChange={updateProject}
    />
  )
}
