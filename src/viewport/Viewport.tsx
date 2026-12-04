import { useEffect, useRef } from 'react'
import type { TemplateId } from '../types'
import { createViewport } from './createViewport'

export function Viewport({ template }: { template: TemplateId }) {
  const hostRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const handle = createViewport(host, template)
    return () => handle.dispose()
  }, [template])

  return <div className="viewport" ref={hostRef} />
}
