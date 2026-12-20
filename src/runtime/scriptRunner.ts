import { partShadow } from '../parts'
import type { Part, ScriptItem, Vec3 } from '../types'
import {
  createStandardLibrary,
  luaToString,
  LuaTable,
  LuauError,
  LuauInterpreter,
  type LuaValue,
  native,
  StopScript,
  type LuaObject,
} from './luau'

export type OutputKind = 'print' | 'warn' | 'error'

export type OutputLine = {
  kind: OutputKind
  source: string
  /** One line of print output or an error message. */
  text: string
  /** The script line for an error, shown as ScriptName:line: message. */
  line?: number
}

export type ScriptRunnerOptions = {
  parts: Part[]
  scripts: ScriptItem[]
  onOutput: (line: OutputLine) => void
  /** Called when a script changes a part, with the temporary play copies. */
  onPartsChange?: (parts: Part[]) => void
  /** Where the play-test character is now, for Touched events. */
  getPlayerPosition?: () => Vec3 | null
  /** Called when a LocalScript changes Humanoid.WalkSpeed. */
  onWalkSpeed?: (speed: number) => void
}

export type ScriptRun = {
  stop: () => void
}

/** Starts every Script and LocalScript in a place. The saved parts never change. */
export function startScripts(options: ScriptRunnerOptions): ScriptRun {
  const session = new ScriptSession(options)
  session.start()
  return { stop: () => session.stop() }
}

// ---------- colour and rotation helpers ----------

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
const rad = (degrees: number) => (degrees * Math.PI) / 180
const deg = (radians: number) => (radians * 180) / Math.PI

function parseHexColor(hex: string): [number, number, number] {
  const digits = hex.replace('#', '').padEnd(6, '0').slice(0, 6)
  return [
    (parseInt(digits.slice(0, 2), 16) || 0) / 255,
    (parseInt(digits.slice(2, 4), 16) || 0) / 255,
    (parseInt(digits.slice(4, 6), 16) || 0) / 255,
  ]
}

function hexFromColor(r: number, g: number, b: number): string {
  const channel = (value: number) =>
    Math.round(clamp(value, 0, 1) * 255)
      .toString(16)
      .padStart(2, '0')
  return `#${channel(r)}${channel(g)}${channel(b)}`
}

/** Rotation matrix for Euler XYZ degrees, matching three's rotation order. */
function matrixFromEuler(rotation: Vec3): [number, number, number, number, number, number, number, number, number] {
  const rx = rad(rotation[0])
  const ry = rad(rotation[1])
  const rz = rad(rotation[2])
  const a = Math.cos(rx)
  const b = Math.sin(rx)
  const c = Math.cos(ry)
  const d = Math.sin(ry)
  const e = Math.cos(rz)
  const f = Math.sin(rz)
  return [c * e, -c * f, d, a * f + b * e * d, a * e - b * f * d, -b * c, b * f - a * e * d, b * e + a * f * d, a * c]
}

function eulerFromMatrix(m: number[]): Vec3 {
  const y = Math.asin(clamp(m[2], -1, 1))
  let x: number
  let z: number
  if (Math.abs(m[2]) < 0.9999999) {
    x = Math.atan2(-m[5], m[8])
    z = Math.atan2(-m[1], m[0])
  } else {
    x = Math.atan2(m[7], m[4])
    z = 0
  }
  return [deg(x), deg(y), deg(z)]
}

function multiplyMatrix(a: number[], b: number[]): number[] {
  const out = new Array<number>(9).fill(0)
  for (let row = 0; row < 3; row += 1) {
    for (let column = 0; column < 3; column += 1) {
      out[row * 3 + column] =
        a[row * 3] * b[column] +
        a[row * 3 + 1] * b[3 + column] +
        a[row * 3 + 2] * b[6 + column]
    }
  }
  return out
}

function rotateVector(m: number[], v: [number, number, number]): [number, number, number] {
  return [
    m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
    m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
    m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
  ]
}

// ---------- Roblox value types ----------

class Vector3Value implements LuaObject {
  constructor(
    public x: number,
    public y: number,
    public z: number,
  ) {}

  luaGet(key: string): LuaValue {
    if (key === 'X') return this.x
    if (key === 'Y') return this.y
    if (key === 'Z') return this.z
    if (key === 'Magnitude') return Math.hypot(this.x, this.y, this.z)
    if (key === 'Unit') {
      const length = Math.hypot(this.x, this.y, this.z) || 1
      return new Vector3Value(this.x / length, this.y / length, this.z / length)
    }
    if (key === 'Dot') {
      return native('Vector3.Dot', (args) => {
        const other = asVector(args[1])
        return [this.x * other.x + this.y * other.y + this.z * other.z]
      })
    }
    if (key === 'Cross') {
      return native('Vector3.Cross', (args) => {
        const other = asVector(args[1])
        return [
          new Vector3Value(
            this.y * other.z - this.z * other.y,
            this.z * other.x - this.x * other.z,
            this.x * other.y - this.y * other.x,
          ),
        ]
      })
    }
    if (key === 'Lerp') {
      return native('Vector3.Lerp', (args) => {
        const other = asVector(args[1])
        const t = asNumber(args[2], 'alpha')
        return [
          new Vector3Value(
            this.x + (other.x - this.x) * t,
            this.y + (other.y - this.y) * t,
            this.z + (other.z - this.z) * t,
          ),
        ]
      })
    }
    if (key === 'FuzzyEq') {
      return native('Vector3.FuzzyEq', (args) => {
        const other = asVector(args[1])
        return [Math.abs(this.x - other.x) < 1e-5 && Math.abs(this.y - other.y) < 1e-5 && Math.abs(this.z - other.z) < 1e-5]
      })
    }
    return undefined
  }

  luaSet(key: string): void {
    throw new LuauError(`Vector3.${key} cannot be changed`)
  }

  luaArith(op: string, other: LuaValue): LuaValue {
    if (other instanceof Vector3Value) {
      if (op === '+') return new Vector3Value(this.x + other.x, this.y + other.y, this.z + other.z)
      if (op === '-') return new Vector3Value(this.x - other.x, this.y - other.y, this.z - other.z)
      if (op === '*') return new Vector3Value(this.x * other.x, this.y * other.y, this.z * other.z)
      if (op === '/') {
        return new Vector3Value(
          other.x === 0 ? Infinity : this.x / other.x,
          other.y === 0 ? Infinity : this.y / other.y,
          other.z === 0 ? Infinity : this.z / other.z,
        )
      }
      return undefined
    }
    if (typeof other === 'number') {
      if (op === '*') return new Vector3Value(this.x * other, this.y * other, this.z * other)
      if (op === '/') {
        return new Vector3Value(
          other === 0 ? Infinity : this.x / other,
          other === 0 ? Infinity : this.y / other,
          other === 0 ? Infinity : this.z / other,
        )
      }
    }
    return undefined
  }

  luaUnary(op: string): LuaValue {
    if (op === '-') return new Vector3Value(-this.x, -this.y, -this.z)
    return undefined
  }

  luaEquals(other: LuaValue): boolean | undefined {
    if (!(other instanceof Vector3Value)) return false
    return this.x === other.x && this.y === other.y && this.z === other.z
  }

  luaToString(): string {
    const clean = (value: number) => String(Math.round(value * 1000) / 1000)
    return `${clean(this.x)}, ${clean(this.y)}, ${clean(this.z)}`
  }

  luaType(): string {
    return 'Vector3'
  }
}

class Color3Value implements LuaObject {
  constructor(
    public r: number,
    public g: number,
    public b: number,
  ) {}

  luaGet(key: string): LuaValue {
    if (key === 'R') return this.r
    if (key === 'G') return this.g
    if (key === 'B') return this.b
    if (key === 'Lerp') {
      return native('Color3.Lerp', (args) => {
        const other = asColor(args[1])
        const t = asNumber(args[2], 'alpha')
        return [
          new Color3Value(
            this.r + (other.r - this.r) * t,
            this.g + (other.g - this.g) * t,
            this.b + (other.b - this.b) * t,
          ),
        ]
      })
    }
    return undefined
  }

  luaSet(key: string): void {
    throw new LuauError(`Color3.${key} cannot be changed`)
  }

  luaEquals(other: LuaValue): boolean | undefined {
    if (!(other instanceof Color3Value)) return false
    return this.r === other.r && this.g === other.g && this.b === other.b
  }

  luaToString(): string {
    return `${round3(this.r)}, ${round3(this.g)}, ${round3(this.b)}`
  }

  luaType(): string {
    return 'Color3'
  }
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000
}

class CFrameValue implements LuaObject {
  constructor(
    public position: [number, number, number],
    public rotation: number[],
  ) {}

  luaGet(key: string): LuaValue {
    if (key === 'Position' || key === 'p') {
      return new Vector3Value(this.position[0], this.position[1], this.position[2])
    }
    if (key === 'X') return this.position[0]
    if (key === 'Y') return this.position[1]
    if (key === 'Z') return this.position[2]
    if (key === 'LookVector') {
      return new Vector3Value(-this.rotation[2], -this.rotation[5], -this.rotation[8])
    }
    if (key === 'RightVector') {
      return new Vector3Value(this.rotation[0], this.rotation[3], this.rotation[6])
    }
    if (key === 'UpVector') {
      return new Vector3Value(this.rotation[1], this.rotation[4], this.rotation[7])
    }
    if (key === 'Inverse') {
      const transpose = [
        this.rotation[0],
        this.rotation[3],
        this.rotation[6],
        this.rotation[1],
        this.rotation[4],
        this.rotation[7],
        this.rotation[2],
        this.rotation[5],
        this.rotation[8],
      ]
      const moved = rotateVector(transpose, [
        -this.position[0],
        -this.position[1],
        -this.position[2],
      ])
      return new CFrameValue(moved, transpose)
    }
    if (key === 'Lerp') {
      return native('CFrame.Lerp', (args) => {
        const other = asCFrame(args[1])
        const t = asNumber(args[2], 'alpha')
        const position: [number, number, number] = [
          this.position[0] + (other.position[0] - this.position[0]) * t,
          this.position[1] + (other.position[1] - this.position[1]) * t,
          this.position[2] + (other.position[2] - this.position[2]) * t,
        ]
        const rotation = this.rotation.map((value, index) => value + (other.rotation[index] - value) * t)
        return [new CFrameValue(position, rotation)]
      })
    }
    if (key === 'ToWorldSpace') {
      return native('CFrame.ToWorldSpace', (args) => [this.multiply(asCFrame(args[1]))])
    }
    if (key === 'PointToWorldSpace') {
      return native('CFrame.PointToWorldSpace', (args) => [this.transformVector(asVector(args[1]))])
    }
    return undefined
  }

  luaSet(key: string): void {
    throw new LuauError(`CFrame.${key} cannot be changed`)
  }

  multiply(other: CFrameValue): CFrameValue {
    const rotated = rotateVector(this.rotation, other.position)
    return new CFrameValue(
      [
        this.position[0] + rotated[0],
        this.position[1] + rotated[1],
        this.position[2] + rotated[2],
      ],
      multiplyMatrix(this.rotation, other.rotation),
    )
  }

  transformVector(vector: Vector3Value): Vector3Value {
    const moved = rotateVector(this.rotation, [vector.x, vector.y, vector.z])
    return new Vector3Value(
      moved[0] + this.position[0],
      moved[1] + this.position[1],
      moved[2] + this.position[2],
    )
  }

  luaArith(op: string, other: LuaValue): LuaValue {
    if (op === '*' && other instanceof CFrameValue) return this.multiply(other)
    if (op === '*' && other instanceof Vector3Value) return this.transformVector(other)
    if (op === '+' && other instanceof Vector3Value) {
      return new CFrameValue(
        [this.position[0] + other.x, this.position[1] + other.y, this.position[2] + other.z],
        [...this.rotation],
      )
    }
    if (op === '-' && other instanceof Vector3Value) {
      return new CFrameValue(
        [this.position[0] - other.x, this.position[1] - other.y, this.position[2] - other.z],
        [...this.rotation],
      )
    }
    return undefined
  }

  luaEquals(other: LuaValue): boolean | undefined {
    if (!(other instanceof CFrameValue)) return false
    const samePosition = this.position.every((value, index) => Math.abs(value - other.position[index]) < 1e-6)
    const sameRotation = this.rotation.every((value, index) => Math.abs(value - other.rotation[index]) < 1e-6)
    return samePosition && sameRotation
  }

  luaToString(): string {
    return `CFrame(${this.position.map((value) => round3(value)).join(', ')})`
  }

  luaType(): string {
    return 'CFrame'
  }
}

function rotationFromEulerDegrees(rotation: Vec3): number[] {
  return [...matrixFromEuler(rotation)]
}

function cframeFromPart(part: Part): CFrameValue {
  return new CFrameValue(
    [part.position[0], part.position[1], part.position[2]],
    rotationFromEulerDegrees(part.rotation),
  )
}

function asVector(value: LuaValue): Vector3Value {
  if (value instanceof Vector3Value) return value
  throw new LuauError(`Vector3 expected, got ${value === undefined ? 'nil' : typeof value}`)
}

function asCFrame(value: LuaValue): CFrameValue {
  if (value instanceof CFrameValue) return value
  throw new LuauError(`CFrame expected, got ${value === undefined ? 'nil' : typeof value}`)
}

function asColor(value: LuaValue): Color3Value {
  if (value instanceof Color3Value) return value
  throw new LuauError(`Color3 expected, got ${value === undefined ? 'nil' : typeof value}`)
}

function asNumber(value: LuaValue, what: string): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  throw new LuauError(`number expected for ${what}, got ${value === undefined ? 'nil' : typeof value}`)
}

function asString(value: LuaValue, what: string): string {
  if (typeof value === 'string') return value
  throw new LuauError(`string expected for ${what}, got ${value === undefined ? 'nil' : typeof value}`)
}

function createColor3Library(): LuaTable {
  return new LuaTable().with({
    new: native('Color3.new', (args) => [
      new Color3Value(
        clamp(asNumber(args[0] ?? 0, 'red'), 0, 1),
        clamp(asNumber(args[1] ?? 0, 'green'), 0, 1),
        clamp(asNumber(args[2] ?? 0, 'blue'), 0, 1),
      ),
    ]),
    fromRGB: native('Color3.fromRGB', (args) => [
      new Color3Value(
        clamp(asNumber(args[0] ?? 0, 'red') / 255, 0, 1),
        clamp(asNumber(args[1] ?? 0, 'green') / 255, 0, 1),
        clamp(asNumber(args[2] ?? 0, 'blue') / 255, 0, 1),
      ),
    ]),
    fromHSV: native('Color3.fromHSV', (args) => {
      const h = ((asNumber(args[0] ?? 0, 'hue') % 1) + 1) % 1
      const s = clamp(asNumber(args[1] ?? 0, 'saturation'), 0, 1)
      const v = clamp(asNumber(args[2] ?? 0, 'value'), 0, 1)
      const i = Math.floor(h * 6)
      const f = h * 6 - i
      const p = v * (1 - s)
      const q = v * (1 - f * s)
      const t = v * (1 - (1 - f) * s)
      switch (i % 6) {
        case 0:
          return [new Color3Value(v, t, p)]
        case 1:
          return [new Color3Value(q, v, p)]
        case 2:
          return [new Color3Value(p, v, t)]
        case 3:
          return [new Color3Value(p, q, v)]
        case 4:
          return [new Color3Value(t, p, v)]
        default:
          return [new Color3Value(v, p, q)]
      }
    }),
  })
}

function createVector3Library(): LuaTable {
  return new LuaTable().with({
    new: native('Vector3.new', (args) => [
      new Vector3Value(
        args[0] === undefined ? 0 : asNumber(args[0], 'x'),
        args[1] === undefined ? 0 : asNumber(args[1], 'y'),
        args[2] === undefined ? 0 : asNumber(args[2], 'z'),
      ),
    ]),
    zero: new Vector3Value(0, 0, 0),
    one: new Vector3Value(1, 1, 1),
  })
}

function createCFrameLibrary(): LuaTable {
  const identity = () => [1, 0, 0, 0, 1, 0, 0, 0, 1]
  return new LuaTable().with({
    new: native('CFrame.new', (args) => {
      if (args.length === 1 && args[0] instanceof Vector3Value) {
        return [new CFrameValue([args[0].x, args[0].y, args[0].z], identity())]
      }
      return [
        new CFrameValue(
          [
            args[0] === undefined ? 0 : asNumber(args[0], 'x'),
            args[1] === undefined ? 0 : asNumber(args[1], 'y'),
            args[2] === undefined ? 0 : asNumber(args[2], 'z'),
          ],
          identity(),
        ),
      ]
    }),
    Angles: native('CFrame.Angles', (args) => [
      new CFrameValue(
        [0, 0, 0],
        matrixFromEuler([
          deg(asNumber(args[0] ?? 0, 'x angle')),
          deg(asNumber(args[1] ?? 0, 'y angle')),
          deg(asNumber(args[2] ?? 0, 'z angle')),
        ]),
      ),
    ]),
    fromEulerAnglesXYZ: native('CFrame.fromEulerAnglesXYZ', (args) => [
      new CFrameValue(
        [0, 0, 0],
        matrixFromEuler([
          deg(asNumber(args[0] ?? 0, 'x angle')),
          deg(asNumber(args[1] ?? 0, 'y angle')),
          deg(asNumber(args[2] ?? 0, 'z angle')),
        ]),
      ),
    ]),
    lookAt: native('CFrame.lookAt', (args) => {
      const from = asVector(args[0])
      const to = asVector(args[1])
      const dx = to.x - from.x
      const dy = to.y - from.y
      const dz = to.z - from.z
      const length = Math.hypot(dx, dy, dz) || 1
      const forward: [number, number, number] = [dx / length, dy / length, dz / length]
      // Roblox's LookVector is the negative Z axis, so Z points from target to eye.
      const zAxis: [number, number, number] = [-forward[0], -forward[1], -forward[2]]
      let xAxis: [number, number, number] = [zAxis[2], 0, -zAxis[0]]
      const xLength = Math.hypot(xAxis[0], xAxis[1], xAxis[2])
      xAxis = xLength < 1e-6 ? [1, 0, 0] : [xAxis[0] / xLength, 0, xAxis[2] / xLength]
      const yAxis: [number, number, number] = [
        zAxis[1] * xAxis[2] - zAxis[2] * xAxis[1],
        zAxis[2] * xAxis[0] - zAxis[0] * xAxis[2],
        zAxis[0] * xAxis[1] - zAxis[1] * xAxis[0],
      ]
      return [
        new CFrameValue(
          [from.x, from.y, from.z],
          [
            xAxis[0],
            yAxis[0],
            zAxis[0],
            xAxis[1],
            yAxis[1],
            zAxis[1],
            xAxis[2],
            yAxis[2],
            zAxis[2],
          ],
        ),
      ]
    }),
  })
}

// ---------- events and connections ----------

type EventHandler = {
  fn: LuaValue
  interp: LuauInterpreter
  connection: LuaConnection
}

class LuaConnection implements LuaObject {
  connected = true

  constructor(private event: LuaEventObject, private handler: EventHandler) {}

  luaGet(key: string): LuaValue {
    if (key === 'Connected') return this.connected
    if (key === 'Disconnect') {
      return native('Connection.Disconnect', () => {
        if (!this.connected) return []
        this.connected = false
        const index = this.event.handlers.indexOf(this.handler)
        if (index >= 0) this.event.handlers.splice(index, 1)
        return []
      })
    }
    return undefined
  }

  luaToString(): string {
    return 'Connection'
  }

  luaType(): string {
    return 'RBXScriptConnection'
  }
}

class LuaEventObject implements LuaObject {
  handlers: EventHandler[] = []

  constructor(private session: ScriptSession) {}

  luaGet(key: string, interp: LuauInterpreter): LuaValue {
    if (key === 'Connect' || key === 'Once') {
      return native(`RBXScriptSignal.${key}`, (args) => {
        const handler: EventHandler = {
          fn: args[1],
          interp,
          connection: undefined as unknown as LuaConnection,
        }
        const connection = new LuaConnection(this, handler)
        handler.connection = connection
        if (key === 'Once') {
          const original = handler.fn
          handler.fn = native('Once callback', async (callArgs, callInterp, line) => {
            connection.connected = false
            const index = this.handlers.indexOf(handler)
            if (index >= 0) this.handlers.splice(index, 1)
            return callInterp.call(original, callArgs, line)
          })
        }
        this.handlers.push(handler)
        return [connection]
      })
    }
    if (key === 'Wait') {
      return native('RBXScriptSignal.Wait', () => {
        return new Promise<LuaValue[]>((resolve) => {
          const waiting: EventHandler = {
            fn: undefined,
            interp,
            connection: undefined as unknown as LuaConnection,
          }
          const connection = new LuaConnection(this, waiting)
          waiting.connection = connection
          waiting.fn = native('Wait callback', (callArgs) => {
            connection.connected = false
            const at = this.handlers.indexOf(waiting)
            if (at >= 0) this.handlers.splice(at, 1)
            resolve(callArgs)
            return []
          })
          if (this.session.stopped) resolve([])
          else this.handlers.push(waiting)
        })
      })
    }
    return undefined
  }

  fire(args: LuaValue[]): void {
    if (this.session.stopped) return
    for (const handler of [...this.handlers]) {
      this.session.launchFor(handler.interp, handler.fn, args)
    }
  }

  luaToString(): string {
    return 'RBXScriptSignal'
  }

  luaType(): string {
    return 'RBXScriptSignal'
  }
}

// ---------- runtime parts ----------

class RuntimePart implements LuaObject {
  part: Part
  cframe: CFrameValue
  anchored = true
  destroyed = false

  constructor(part: Part, private world: RuntimeWorld) {
    this.part = clonePart(part)
    this.cframe = cframeFromPart(this.part)
  }

  private syncFromCFrame(): void {
    this.part.position = [this.cframe.position[0], this.cframe.position[1], this.cframe.position[2]]
    this.part.rotation = eulerFromMatrix(this.cframe.rotation)
  }

  private update(): void {
    this.world.notifyParts()
  }

  luaGet(key: string): LuaValue {
    switch (key) {
      case 'Name':
        return this.part.name
      case 'ClassName':
        return this.part.shape === 'spawnLocation' ? 'SpawnLocation' : 'Part'
      case 'CFrame':
        return this.cframe
      case 'Position':
        return new Vector3Value(this.cframe.position[0], this.cframe.position[1], this.cframe.position[2])
      case 'Rotation':
        return new Vector3Value(this.part.rotation[0], this.part.rotation[1], this.part.rotation[2])
      case 'Size':
        return new Vector3Value(this.part.size[0], this.part.size[1], this.part.size[2])
      case 'Color':
        return new Color3Value(...parseHexColor(this.part.color))
      case 'Transparency':
        return this.part.transparency ?? 0
      case 'CanCollide':
        return this.part.canCollide !== false
      case 'Anchored':
        return this.anchored
      case 'Parent':
        if (this.part.parentId) return this.world.findPartById(this.part.parentId)
        return this.world.workspace
      case 'Touched':
        return this.world.touchedEvent(this)
      case 'IsA':
        return native('Instance.IsA', (args) => {
          const className = asString(args[1], 'className')
          const own = this.part.shape === 'spawnLocation' ? 'SpawnLocation' : 'Part'
          return [
            className === own ||
              className === 'Part' ||
              className === 'BasePart' ||
              className === 'Instance',
          ]
        })
      case 'FindFirstChild':
        return native('Instance.FindFirstChild', (args) => {
          const name = asString(args[1], 'name')
          return [this.world.childrenOf(this).find((child) => child.part.name === name)]
        })
      case 'GetChildren':
        return native('Instance.GetChildren', () => {
          const table = new LuaTable()
          this.world.childrenOf(this).forEach((child, index) => table.set(index + 1, child))
          return [table]
        })
      case 'WaitForChild':
        return native('Instance.WaitForChild', async (args, callInterp) => {
          const name = asString(args[1], 'name')
          while (true) {
            if (this.world.session.stopped) throw new StopScript()
            const child = this.world.childrenOf(this).find((entry) => entry.part.name === name)
            if (child) return [child]
            await this.world.session.sleep(50)
            callInterp.resetBudget()
          }
        })
      case 'Destroy':
        return native('Instance.Destroy', () => {
          this.world.destroyPart(this)
          return []
        })
      default:
        return undefined
    }
  }

  async luaSet(key: string, value: LuaValue): Promise<void> {
    switch (key) {
      case 'Name':
        this.part.name = asString(value, 'Name')
        break
      case 'CFrame':
        this.cframe = asCFrame(value)
        this.syncFromCFrame()
        break
      case 'Position': {
        const position = asVector(value)
        this.cframe = new CFrameValue([position.x, position.y, position.z], [...this.cframe.rotation])
        this.syncFromCFrame()
        break
      }
      case 'Rotation': {
        const rotation = asVector(value)
        this.cframe = new CFrameValue([...this.cframe.position], matrixFromEuler([rotation.x, rotation.y, rotation.z]))
        this.syncFromCFrame()
        break
      }
      case 'Size': {
        const size = asVector(value)
        this.part.size = [
          clamp(size.x, 0.1, 512),
          clamp(size.y, 0.1, 512),
          clamp(size.z, 0.1, 512),
        ]
        break
      }
      case 'Color': {
        const color = asColor(value)
        this.part.color = hexFromColor(color.r, color.g, color.b)
        break
      }
      case 'Transparency':
        this.part.transparency = clamp(asNumber(value, 'Transparency'), 0, 1)
        break
      case 'CanCollide':
        if (typeof value !== 'boolean') throw new LuauError('boolean expected for CanCollide')
        this.part.canCollide = value
        break
      case 'Anchored':
        if (typeof value !== 'boolean') throw new LuauError('boolean expected for Anchored')
        this.anchored = value
        break
      default:
        throw new LuauError(`'${key}' is not a valid member of Part`)
    }
    this.update()
  }

  luaToString(): string {
    return this.part.name
  }

  luaType(): string {
    return 'Instance'
  }
}

function clonePart(part: Part): Part {
  return {
    ...part,
    position: [part.position[0], part.position[1], part.position[2]],
    size: [part.size[0], part.size[1], part.size[2]],
    rotation: [part.rotation[0], part.rotation[1], part.rotation[2]],
    transparency: part.transparency ?? 0,
    canCollide: part.canCollide !== false,
  }
}

// ---------- player and services ----------

class HumanoidObject implements LuaObject {
  health = 100
  maxHealth = 100
  walkSpeed = 16
  jumpPower = 50

  constructor(private world: RuntimeWorld) {}

  luaGet(key: string): LuaValue {
    if (key === 'Health') return this.health
    if (key === 'MaxHealth') return this.maxHealth
    if (key === 'WalkSpeed') return this.walkSpeed
    if (key === 'JumpPower') return this.jumpPower
    if (key === 'Name') return 'Humanoid'
    if (key === 'ClassName') return 'Humanoid'
    if (key === 'TakeDamage') {
      return native('Humanoid.TakeDamage', (args) => {
        this.health = clamp(this.health - asNumber(args[1] ?? 0, 'damage'), 0, this.maxHealth)
        return []
      })
    }
    return undefined
  }

  luaSet(key: string, value: LuaValue): void {
    if (key === 'Health') {
      this.health = clamp(asNumber(value, 'Health'), 0, this.maxHealth)
      return
    }
    if (key === 'MaxHealth') {
      this.maxHealth = Math.max(1, asNumber(value, 'MaxHealth'))
      return
    }
    if (key === 'WalkSpeed') {
      this.walkSpeed = Math.max(0, asNumber(value, 'WalkSpeed'))
      this.world.session.walkSpeed(this.walkSpeed)
      return
    }
    if (key === 'JumpPower') {
      this.jumpPower = Math.max(0, asNumber(value, 'JumpPower'))
      return
    }
    throw new LuauError(`'${key}' is not a valid member of Humanoid`)
  }

  luaToString(): string {
    return 'Humanoid'
  }

  luaType(): string {
    return 'Instance'
  }
}

class CharacterObject implements LuaObject {
  humanoid: HumanoidObject

  constructor(private world: RuntimeWorld) {
    this.humanoid = new HumanoidObject(world)
  }

  luaGet(key: string): LuaValue {
    if (key === 'Name') return 'Player'
    if (key === 'ClassName') return 'Model'
    if (key === 'Parent') return this.world.workspace
    if (key === 'Humanoid') return this.humanoid
    if (key === 'FindFirstChild' || key === 'WaitForChild') {
      return native(`Model.${key}`, (args) => {
        const name = asString(args[1], 'name')
        return name === 'Humanoid' ? [this.humanoid] : [undefined]
      })
    }
    if (key === 'FindFirstChildOfClass') {
      return native('Model.FindFirstChildOfClass', (args) => {
        const className = asString(args[1], 'className')
        return className === 'Humanoid' ? [this.humanoid] : [undefined]
      })
    }
    if (key === 'IsA') {
      return native('Instance.IsA', (args) => {
        const className = asString(args[1], 'className')
        return [className === 'Model' || className === 'Instance']
      })
    }
    return undefined
  }

  luaToString(): string {
    return 'Player'
  }

  luaType(): string {
    return 'Instance'
  }
}

class PlayerObject implements LuaObject {
  character: CharacterObject
  characterAdded: LuaEventObject

  constructor(world: RuntimeWorld) {
    this.character = new CharacterObject(world)
    this.characterAdded = new LuaEventObject(world.session)
  }

  luaGet(key: string): LuaValue {
    if (key === 'Name') return 'Player'
    if (key === 'DisplayName') return 'Player'
    if (key === 'ClassName') return 'Player'
    if (key === 'Character') return this.character
    if (key === 'CharacterAdded') return this.characterAdded
    if (key === 'FindFirstChild' || key === 'WaitForChild') {
      return native(`Player.${key}`, (args) => {
        const name = asString(args[1], 'name')
        return name === 'Character' ? [this.character] : [undefined]
      })
    }
    if (key === 'IsA') {
      return native('Instance.IsA', (args) => {
        const className = asString(args[1], 'className')
        return [className === 'Player' || className === 'Instance']
      })
    }
    return undefined
  }

  luaToString(): string {
    return 'Player'
  }

  luaType(): string {
    return 'Instance'
  }
}

class PlayersService implements LuaObject {
  player: PlayerObject
  playerAdded: LuaEventObject

  constructor(world: RuntimeWorld) {
    this.player = new PlayerObject(world)
    this.playerAdded = new LuaEventObject(world.session)
  }

  luaGet(key: string): LuaValue {
    if (key === 'LocalPlayer') return this.player
    if (key === 'PlayerAdded') return this.playerAdded
    if (key === 'Name') return 'Players'
    if (key === 'ClassName') return 'Players'
    if (key === 'GetPlayers') {
      return native('Players.GetPlayers', () => {
        const table = new LuaTable()
        table.set(1, this.player)
        return [table]
      })
    }
    return undefined
  }

  luaToString(): string {
    return 'Players'
  }

  luaType(): string {
    return 'Instance'
  }
}

class WorkspaceObject implements LuaObject {
  constructor(private world: RuntimeWorld) {}

  luaGet(key: string): LuaValue {
    if (key === 'Name') return 'Workspace'
    if (key === 'ClassName') return 'Workspace'
    if (key === 'WaitForChild') {
      return native('Workspace.WaitForChild', async (args, interp) => {
        const name = asString(args[1], 'name')
        while (true) {
          if (this.world.session.stopped) throw new StopScript()
          const part = this.world.findPart(name)
          if (part) return [part]
          await this.world.session.sleep(50)
          interp.resetBudget()
        }
      })
    }
    if (key === 'FindFirstChild') {
      return native('Workspace.FindFirstChild', (args) => [
        this.world.findPart(asString(args[1], 'name')),
      ])
    }
    if (key === 'GetChildren') {
      return native('Workspace.GetChildren', () => {
        const table = new LuaTable()
        this.world.parts.forEach((part, index) => table.set(index + 1, part))
        return [table]
      })
    }
    return this.world.findPart(key)
  }

  luaToString(): string {
    return 'Workspace'
  }

  luaType(): string {
    return 'Instance'
  }
}

class ScriptSelfObject implements LuaObject {
  constructor(private item: ScriptItem, private world: RuntimeWorld) {}

  luaGet(key: string): LuaValue {
    if (key === 'Name') return this.item.name
    if (key === 'ClassName') return this.item.kind
    if (key === 'Parent') {
      if (this.item.parentId) return this.world.findPartById(this.item.parentId)
      return this.world.workspace
    }
    return undefined
  }

  luaToString(): string {
    return this.item.name
  }

  luaType(): string {
    return 'Instance'
  }
}

class GameObject implements LuaObject {
  players: PlayersService

  constructor(private world: RuntimeWorld) {
    this.players = new PlayersService(world)
  }

  luaGet(key: string): LuaValue {
    if (key === 'Workspace') return this.world.workspace
    if (key === 'Players') return this.players
    if (key === 'Name') return 'game'
    if (key === 'GetService') {
      return native('DataModel.GetService', (args) => {
        const name = asString(args[1], 'service name')
        if (name === 'Players') return [this.players]
        if (name === 'Workspace') return [this.world.workspace]
        return [new ServiceStub(name)]
      })
    }
    return undefined
  }

  luaToString(): string {
    return 'game'
  }

  luaType(): string {
    return 'Instance'
  }
}

class ServiceStub implements LuaObject {
  constructor(private name: string) {}

  luaGet(key: string): LuaValue {
    if (key === 'Name') return this.name
    if (key === 'ClassName') return this.name
    return undefined
  }

  luaToString(): string {
    return this.name
  }
}

// ---------- session ----------

type ScriptContext = {
  script: ScriptItem
  interp?: LuauInterpreter
}

class RuntimeWorld {
  parts: RuntimePart[]
  readonly workspace: WorkspaceObject
  readonly game: GameObject
  readonly players: PlayersService
  readonly character: CharacterObject
  private touched = new Map<string, LuaEventObject>()
  private touching = new Map<string, boolean>()
  private frame: number | null = null

  constructor(readonly session: ScriptSession, sourceParts: Part[]) {
    this.parts = sourceParts.map((part) => new RuntimePart(part, this))
    this.workspace = new WorkspaceObject(this)
    this.game = new GameObject(this)
    this.players = this.game.players
    this.character = this.players.player.character
  }

  findPart(name: string): RuntimePart | undefined {
    return this.parts.find((part) => !part.destroyed && part.part.name === name)
  }

  findPartById(id: string): RuntimePart | undefined {
    return this.parts.find((part) => !part.destroyed && part.part.id === id)
  }

  childrenOf(parent: RuntimePart): RuntimePart[] {
    return this.parts.filter((part) => !part.destroyed && part.part.parentId === parent.part.id)
  }

  touchedEvent(part: RuntimePart): LuaEventObject {
    let event = this.touched.get(part.part.id)
    if (!event) {
      event = new LuaEventObject(this.session)
      this.touched.set(part.part.id, event)
    }
    return event
  }

  destroyPart(part: RuntimePart): void {
    part.destroyed = true
    this.touched.delete(part.part.id)
    this.notifyParts()
  }

  snapshot(): Part[] {
    return this.parts
      .filter((part) => !part.destroyed)
      .map((part) => clonePart(part.part))
  }

  notifyParts(): void {
    this.session.partsChanged(this.snapshot())
  }

  startTouchLoop(): void {
    if (typeof requestAnimationFrame !== 'function') return
    const step = () => {
      if (this.session.stopped) return
      this.checkTouches()
      this.frame = requestAnimationFrame(step)
    }
    this.frame = requestAnimationFrame(step)
  }

  stopTouchLoop(): void {
    if (this.frame !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.frame)
    }
    this.frame = null
  }

  private checkTouches(): void {
    const position = this.session.getPlayerPosition()
    if (!position) return
    const [px, py, pz] = position
    const radius = 1.2
    const height = 5.2
    for (const part of this.parts) {
      if (part.destroyed) continue
      const event = this.touched.get(part.part.id)
      if (!event || event.handlers.length === 0) continue
      const half = partShadow(part.part.size, part.part.rotation)
      const overlap =
        px + radius > part.part.position[0] - half[0] &&
        px - radius < part.part.position[0] + half[0] &&
        py + height > part.part.position[1] - half[1] &&
        py < part.part.position[1] + half[1] &&
        pz + radius > part.part.position[2] - half[2] &&
        pz - radius < part.part.position[2] + half[2]
      const was = this.touching.get(part.part.id) ?? false
      if (overlap && !was) {
        this.touching.set(part.part.id, true)
        event.fire([this.character])
      } else if (!overlap && was) {
        this.touching.set(part.part.id, false)
      }
    }
  }
}

class ScriptSession {
  stopped = false
  private world: RuntimeWorld
  private timers = new Set<{ timer: number; resolve: () => void }>()
  private interpreters = new WeakMap<LuauInterpreter, ScriptItem>()
  private dirty = false
  private scheduled = false

  constructor(private options: ScriptRunnerOptions) {
    this.world = new RuntimeWorld(this, options.parts)
  }

  start(): void {
    for (const script of this.options.scripts) {
      if (script.kind !== 'Script' && script.kind !== 'LocalScript') continue
      const context: ScriptContext = { script }
      const globals = this.globalsFor(context)
      const interp = new LuauInterpreter(globals, { checkStop: () => this.stopped })
      context.interp = interp
      this.interpreters.set(interp, script)
      const source = script.source ?? ''
      if (source.trim() === '') continue
      void interp.run(source).catch((error: unknown) => {
        this.handleError(script, error)
      })
    }
    this.world.startTouchLoop()
  }

  stop(): void {
    if (this.stopped) return
    this.stopped = true
    this.world.stopTouchLoop()
    for (const entry of [...this.timers]) {
      window.clearTimeout(entry.timer)
      entry.resolve()
    }
    this.timers.clear()
  }

  emit(script: ScriptItem, kind: OutputKind, text: string, line?: number): void {
    if (this.stopped) return
    this.options.onOutput({ kind, source: script.name, text, line })
  }

  sleep(milliseconds: number): Promise<void> {
    if (this.stopped) return Promise.resolve()
    return new Promise((resolve) => {
      const entry = {
        timer: 0,
        resolve: () => resolve(),
      }
      entry.timer = window.setTimeout(() => {
        this.timers.delete(entry)
        resolve()
      }, Math.max(0, milliseconds))
      this.timers.add(entry)
    })
  }

  handleError(script: ScriptItem, error: unknown): void {
    if (this.stopped || error instanceof StopScript) return
    let message: string
    let line = 1
    if (error instanceof LuauError) {
      message = error.message
      if (error.line !== undefined) line = error.line
    } else if (error instanceof Error) message = error.message
    else message = String(error)
    this.emit(script, 'error', message, line)
  }

  launchFor(interp: LuauInterpreter, fn: LuaValue, args: LuaValue[]): void {
    if (this.stopped) return
    const script = this.interpreters.get(interp)
    void (async () => {
      try {
        await interp.call(fn, args, 0)
      } catch (error) {
        if (script) this.handleError(script, error)
      }
    })()
  }

  partsChanged(parts: Part[]): void {
    if (this.stopped) return
    this.pendingParts = parts
    this.dirty = true
    if (this.scheduled) return
    this.scheduled = true
    queueMicrotask(() => {
      this.scheduled = false
      if (this.stopped || !this.dirty) return
      this.dirty = false
      const next = this.pendingParts
      if (next) this.options.onPartsChange?.(next)
    })
  }

  private pendingParts: Part[] | null = null

  walkSpeed(speed: number): void {
    if (this.stopped) return
    this.options.onWalkSpeed?.(speed)
  }

  getPlayerPosition(): Vec3 | null {
    return this.options.getPlayerPosition?.() ?? null
  }

  private globalsFor(context: ScriptContext): Record<string, LuaValue> {
    const script = context.script
    const session = this
    const print = native('print', (args) => {
      session.emit(script, 'print', args.map((value) => luaToString(value)).join('\t'))
      return []
    })
    const warn = native('warn', (args) => {
      session.emit(script, 'warn', args.map((value) => luaToString(value)).join('\t'))
      return []
    })
    const wait = native('wait', async (args, interp) => {
      const seconds = args[0] === undefined ? 0 : asNumber(args[0], 'wait time')
      const started = performance.now()
      await session.sleep(Math.max(0, seconds) * 1000)
      if (session.stopped) throw new StopScript()
      interp.resetBudget()
      return [(performance.now() - started) / 1000]
    })
    const task = new LuaTable().with({
      wait,
      spawn: native('task.spawn', (args, interp) => {
        session.launchFor(interp, args[0], args.slice(1))
        return []
      }),
      defer: native('task.defer', (args, interp) => {
        queueMicrotask(() => {
          if (!session.stopped) session.launchFor(interp, args[0], args.slice(1))
        })
        return []
      }),
      cancel: native('task.cancel', () => []),
    })
    const stdlib = createStandardLibrary()
    return {
      ...stdlib,
      print,
      warn,
      wait,
      task,
      tick: native('tick', () => [performance.now() / 1000]),
      time: native('time', () => [Math.floor(Date.now() / 1000)]),
      math: stdlib.math,
      Vector3: createVector3Library(),
      CFrame: createCFrameLibrary(),
      Color3: createColor3Library(),
      workspace: this.world.workspace,
      game: this.world.game,
      Players: this.world.players,
      script: new ScriptSelfObject(script, this.world),
      Enum: new LuaTable(),
    }
  }
}
