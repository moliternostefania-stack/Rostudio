import { ChevronDownIcon, CubeIcon, LayersIcon, PeopleIcon, SunIcon } from './icons'

export function Explorer() {
  return (
    <div className="tree" aria-label="Explorer tree">
      <div className="row">
        <span className="row-chev">
          <ChevronDownIcon size={14} />
        </span>
        <span className="row-icon">
          <LayersIcon size={16} />
        </span>
        <span>Workspace</span>
      </div>
      <div className="row child">
        <span className="row-chev" />
        <span className="row-icon">
          <CubeIcon size={16} />
        </span>
        <span>Baseplate</span>
      </div>
      <div className="row">
        <span className="row-chev" />
        <span className="row-icon">
          <SunIcon size={16} />
        </span>
        <span>Lighting</span>
      </div>
      <div className="row">
        <span className="row-chev" />
        <span className="row-icon">
          <PeopleIcon size={16} />
        </span>
        <span>Players</span>
      </div>
      <p className="caption">No parts added yet.</p>
    </div>
  )
}
