import { getMaterial, getSpec } from './parts'
import type { Part, PartMaterial, PartShape, ScriptItem, Vec3 } from './types'

/** The key stays on this device; it is never saved with a place or baked into the app. */
const KEY_STORAGE = 'rostudio.aiKey'
/** Which helper writes the code, and which model when the key is used. */
const SETTINGS_STORAGE = 'rostudio.aiSettings'
/** Model ids that answered 404 for the saved key on this device. */
const UNAVAILABLE_STORAGE = 'rostudio.aiUnavailable'
const API_ROOT = 'https://generativelanguage.googleapis.com/v1beta'

/** A model this app can ask for text. */
export type AiModel = { id: string; label: string }

/** A short label on a model row, so the list can be read at a glance. */
export type ModelTag = 'Free' | 'Paid' | 'Preview'

/**
 * Free and Paid come from the model family, not from Google's price list: every
 * Flash model has a free tier, and Pro and the top models need a paid plan on
 * most keys. The Settings sheet says this in one line.
 */
export function modelTags(id: string): ModelTag[] {
  const tags: ModelTag[] = []
  if (id.includes('preview')) tags.push('Preview')
  tags.push(id.includes('flash') ? 'Free' : 'Paid')
  return tags
}

/**
 * The models offered before the live list is loaded. These three are stable
 * aliases that point at the newest release of each size, so they keep working.
 */
export const BEST_MODELS: AiModel[] = [
  { id: 'gemini-flash-latest', label: 'Gemini Flash (latest)' },
  { id: 'gemini-pro-latest', label: 'Gemini Pro (latest)' },
  { id: 'gemini-flash-lite-latest', label: 'Gemini Flash-Lite (latest)' },
]

/** On this device: ready-made code patterns, no key, no internet. */
export type AiMode = 'device' | 'gemini'

export type AiSettings = {
  mode: AiMode
  model: string
}

export const DEFAULT_AI_SETTINGS: AiSettings = {
  mode: 'device',
  model: BEST_MODELS[0].id,
}

/** The assistant has one job: write Luau that this small editor can show. */
const SYSTEM = `You are Studio AI, the helper inside Rostudio, a small Roblox Studio style app.
Write Luau code for the script the user describes.
Use standard Roblox Luau APIs. Keep the code short and complete.
Reply with code only. Do not use markdown fences. Do not add notes.`

export function loadAiKey(): string {
  try {
    return localStorage.getItem(KEY_STORAGE) ?? ''
  } catch {
    return ''
  }
}

export function saveAiKey(key: string): void {
  const next = key.trim()
  try {
    const previous = localStorage.getItem(KEY_STORAGE) ?? ''
    localStorage.setItem(KEY_STORAGE, next)
    // The 404 marks belong to one key. A different key starts with a clean list.
    if (next !== previous) localStorage.removeItem(UNAVAILABLE_STORAGE)
  } catch {
    // Storage can be blocked; the key still works for this session.
  }
}

/** The model ids that answered 404 for the saved key on this device. */
export function loadUnavailableModels(): string[] {
  try {
    const saved = JSON.parse(localStorage.getItem(UNAVAILABLE_STORAGE) ?? '[]') as unknown
    return Array.isArray(saved) ? saved.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

function saveUnavailableModels(ids: string[]): void {
  try {
    localStorage.setItem(UNAVAILABLE_STORAGE, JSON.stringify(ids))
  } catch {
    // Storage can be blocked; the mark then lasts for this session only.
  }
}

/** A model that answered 404 is not offered again for this key. */
export function rememberUnavailableModel(id: string): void {
  const ids = loadUnavailableModels()
  if (ids.includes(id)) return
  saveUnavailableModels([...ids, id])
}

/** A model that answered again is available: clear its old 404 mark. */
export function forgetUnavailableModel(id: string): void {
  const ids = loadUnavailableModels()
  if (!ids.includes(id)) return
  saveUnavailableModels(ids.filter((entry) => entry !== id))
}

export function loadAiSettings(): AiSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE)
    if (!raw) return { ...DEFAULT_AI_SETTINGS }
    const saved = JSON.parse(raw) as Partial<AiSettings>
    return {
      mode: saved.mode === 'gemini' ? 'gemini' : 'device',
      model: typeof saved.model === 'string' && saved.model !== '' ? saved.model : DEFAULT_AI_SETTINGS.model,
    }
  } catch {
    return { ...DEFAULT_AI_SETTINGS }
  }
}

export function saveAiSettings(next: AiSettings): void {
  try {
    localStorage.setItem(SETTINGS_STORAGE, JSON.stringify(next))
  } catch {
    // Storage can be blocked; the choice still holds for this session.
  }
}

/** The model picker's label for the chosen helper. */
export function modelLabel(settings: AiSettings, models: AiModel[]): string {
  if (settings.mode === 'device') return 'On this device · no key'
  return models.find((model) => model.id === settings.model)?.label ?? settings.model
}

// ---------- on-device helper ----------

/** A part the words in the Insert sheet ask for. */
export type PartRequest = {
  shape: PartShape
  size: Vec3
  color: string
  material: PartMaterial
  count: number
  /** One line the Insert sheet shows after the build. */
  label: string
}

const COLOR_WORDS: { words: RegExp; hex: string; name: string }[] = [
  { words: /\bred\b/, hex: '#c4281c', name: 'Red' },
  { words: /\borange\b/, hex: '#d86b1a', name: 'Orange' },
  { words: /\byellow\b/, hex: '#f5cd30', name: 'Yellow' },
  { words: /\bgreen\b/, hex: '#4b974b', name: 'Green' },
  { words: /\bblue\b/, hex: '#0d69ac', name: 'Blue' },
  { words: /\b(violet|purple)\b/, hex: '#6b327c', name: 'Violet' },
  { words: /\bpink\b/, hex: '#e68aa4', name: 'Pink' },
  { words: /\bbrown\b/, hex: '#6b3f24', name: 'Brown' },
  { words: /\bwhite\b/, hex: '#f2f3f3', name: 'White' },
  { words: /\b(black|dark)\b/, hex: '#1b2a34', name: 'Black' },
  { words: /\b(grey|gray|stone)\b/, hex: '#a3a2a5', name: 'Grey' },
]

const MATERIAL_WORDS: { words: RegExp; material: PartMaterial }[] = [
  { words: /\b(neon|glow|glowing|light)\b/, material: 'Neon' },
  { words: /\b(glass|clear|transparent|see-?through)\b/, material: 'Glass' },
  { words: /\b(diamond ?plate|tread ?plate)\b/, material: 'DiamondPlate' },
  { words: /\b(cobblestone|cobble)\b/, material: 'Cobblestone' },
  { words: /\bconcrete\b|\bcement\b/, material: 'Concrete' },
  { words: /\bgranite\b/, material: 'Granite' },
  { words: /\bmarble\b/, material: 'Marble' },
  { words: /\bslate\b/, material: 'Slate' },
  { words: /\bbricks?\b/, material: 'Brick' },
  { words: /\b(wood ?planks?|planks?|floorboards?)\b/, material: 'WoodPlanks' },
  { words: /\b(grass|lawn|turf)\b/, material: 'Grass' },
  { words: /\bsand\b/, material: 'Sand' },
  { words: /\b(fabric|cloth|woven)\b/, material: 'Fabric' },
  { words: /\b(ice|icy)\b/, material: 'Ice' },
  { words: /\b(metal|steel|iron|chrome)\b/, material: 'Metal' },
  { words: /\b(wood|wooden)\b/, material: 'Wood' },
]

const SHAPE_WORDS: { words: RegExp; shape: PartShape }[] = [
  { words: /\b(spawn ?location|spawn ?pad|spawn ?point|spawn)\b/, shape: 'spawnLocation' },
  { words: /\bcorner ?wedge\b/, shape: 'cornerWedge' },
  { words: /\b(wedge|ramp|slope)\b/, shape: 'wedge' },
  { words: /\b(sphere|ball|orb)\b/, shape: 'sphere' },
  { words: /\b(cylinder|pipe|column|tube|barrel)\b/, shape: 'cylinder' },
]

/** Reads a size like `8x1x8`, `8 by 1 by 8` or `flat`; the shape's own size when nothing is said. */
function readSize(task: string, fallback: Vec3): Vec3 {
  const triple = task.match(
    /(\d+(?:\.\d+)?)\s*(?:x|×|by)\s*(\d+(?:\.\d+)?)\s*(?:x|×|by)\s*(\d+(?:\.\d+)?)/,
  )
  if (triple) {
    return [Number(triple[1]), Number(triple[2]), Number(triple[3])].map((value) =>
      Math.min(512, Math.max(1, Math.round(value * 100) / 100)),
    ) as Vec3
  }
  if (/\b(flat|plate|floor|ground)\b/.test(task)) return [16, 1, 16]
  const single = task.match(/(\d+(?:\.\d+)?)\s*studs?/)
  if (single) {
    const value = Math.min(512, Math.max(1, Math.round(Number(single[1]) * 100) / 100))
    return [value, value, value]
  }
  return fallback
}

/** Reads `3 parts`, `a row of 5` or nothing as a count of 1 to 24. */
function readCount(task: string): number {
  const said = task.match(
    // Not a size: the number in `8x1x8` is part of a size, not a count.
    /(?<![\w.x])(\d{1,2})\s+(?:[\w.]+\s+){0,3}(?:parts?|blocks?|spheres?|balls?|cylinders?|wedges?|copies)\b/,
  )
  const row = task.match(/\b(?:row|line|stack) of (\d{1,2})\b/)
  const count = Number(said?.[1] ?? row?.[1] ?? 1)
  return Number.isFinite(count) ? Math.min(24, Math.max(1, Math.round(count))) : 1
}

/**
 * Turns plain words into the part the Insert sheet should build. It never
 * fails: words it does not know leave the Roblox defaults in place.
 */
export function describeParts(task: string): PartRequest {
  const words = ` ${task.toLowerCase()} `
  const shape = SHAPE_WORDS.find((entry) => entry.words.test(words))?.shape ?? 'block'
  const spec = getSpec(shape)
  const color = COLOR_WORDS.find((entry) => entry.words.test(words))
  const material = MATERIAL_WORDS.find((entry) => entry.words.test(words))?.material
  const size = readSize(words, spec.size)
  const count = readCount(words)
  const hex = color?.hex ?? spec.color
  const materialId = material ?? 'SmoothPlastic'
  const colorName = color?.name ?? 'Stone grey'
  const label =
    `${count} ${count === 1 ? spec.label.toLowerCase() : `${spec.label.toLowerCase()}s`}` +
    ` · ${size.map((value) => (Number.isInteger(value) ? value : value.toFixed(1))).join(' × ')} studs` +
    ` · ${colorName} · ${getMaterial(materialId).label}`
  return { shape, size, color: hex, material: materialId, count, label }
}

/** A Luau string literal for text this helper copies from the user. */
function luaString(text: string): string {
  return JSON.stringify(text.replace(/\s+/g, ' ').trim())
}

/** The name of the part the helper works on, or a plain placeholder. */
function targetName(parts: Part[]): string {
  return parts[0]?.name ?? 'Part'
}

/**
 * Ready-made Luau for common asks. This runs on the phone: no key, no internet.
 * It picks the closest pattern and fills in the part name and the words used.
 */
export function localScript(task: string, script: ScriptItem, parts: Part[]): string {
  const words = ` ${task.toLowerCase()} `
  const target = luaString(targetName(parts))

  if (/\b(spin|spinning|rotate|rotating|turn|turning)\b/.test(words)) {
    return [
      `local part = workspace:WaitForChild(${target})`,
      '',
      'while true do',
      '\ttask.wait(0.05)',
      '\tpart.CFrame = part.CFrame * CFrame.Angles(0, math.rad(3), 0)',
      'end',
    ].join('\n')
  }

  if (/\b(touch|touched|damage|hurt|kill|trap|lava|brick)\b/.test(words)) {
    return [
      `local part = workspace:WaitForChild(${target})`,
      '',
      'part.Touched:Connect(function(hit)',
      '\tlocal humanoid = hit.Parent and hit.Parent:FindFirstChildOfClass("Humanoid")',
      '\tif humanoid then',
      '\t\thumanoid.Health = 0',
      '\tend',
      'end)',
    ].join('\n')
  }

  if (/\b(rainbow|colou?r|colou?rs|flash|fade)\b/.test(words)) {
    return [
      `local part = workspace:WaitForChild(${target})`,
      '',
      'task.spawn(function()',
      '\twhile true do',
      '\t\tfor hue = 0, 1, 0.01 do',
      '\t\t\tpart.Color = Color3.fromHSV(hue, 1, 1)',
      '\t\t\ttask.wait(0.05)',
      '\t\tend',
      '\tend',
      'end)',
    ].join('\n')
  }

  if (script.kind === 'LocalScript' && /\b(speed|walk|walking|run|running|faster|slow)\b/.test(words)) {
    return [
      'local Players = game:GetService("Players")',
      'local player = Players.LocalPlayer',
      '',
      'local function boost(character)',
      '\tlocal humanoid = character:WaitForChild("Humanoid")',
      '\thumanoid.WalkSpeed = 32',
      'end',
      '',
      'if player.Character then',
      '\tboost(player.Character)',
      'end',
      'player.CharacterAdded:Connect(boost)',
    ].join('\n')
  }

  if (/\b(print|say|hello|message|log|show)\b/.test(words)) {
    const said = task.match(/"([^"]+)"/)?.[1]
    const text = said ?? task.trim()
    return `print(${luaString(text)})`
  }

  // Nothing matched: a small, safe loop that says what the script is for.
  return [
    `-- ${task.replace(/\s+/g, ' ').trim()}`,
    'task.spawn(function()',
    '\twhile true do',
    `\t\tprint(${luaString(task)})`,
    '\t\ttask.wait(1)',
    '\tend',
    'end)',
  ].join('\n')
}

// ---------- Gemini ----------

type GeminiReply = {
  candidates?: {
    content?: { parts?: { text?: string; thought?: boolean }[] }
    finishReason?: string
  }[]
  promptFeedback?: { blockReason?: string }
}

type GeminiError = { error?: { code?: number; message?: string; status?: string } }

/** The model a 404 names as the replacement, with any full stop left out. */
function suggestion(body: GeminiError | null): string | undefined {
  return body?.error?.message?.match(/use models\/([A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*)/)?.[1]
}

/** Adds the next step to the API's own words, for the errors people hit. */
function errorMessage(status: number, body: GeminiError | null): string {
  const said = body?.error?.message?.trim()
  const statusWord = body?.error?.status ?? ''
  if (said && (/API key/i.test(said) || statusWord === 'INVALID_ARGUMENT' || status === 400)) {
    return `${said} Open Settings and paste a good key.`
  }
  if (status === 401 || status === 403) {
    return `${said ?? 'This key is not allowed to use that model.'} Check the key and model in Settings.`
  }
  if (status === 404) {
    // Gemini names the model it wants new keys to use instead.
    const hint = suggestion(body)
    if (hint) return `Gemini suggests ${hint} instead. Open Settings and pick it.`
    return `${said ?? 'That model is not available.'} Open Settings and pick another model.`
  }
  if (status === 429) {
    // A daily limit needs another model; a per-minute limit needs a short wait.
    if (/limit: 0|per day/i.test(said ?? '')) {
      return 'The free tier has no quota for that model today. Open Settings and pick another model.'
    }
    return 'Too many asks for this key. Wait a minute and try again.'
  }
  if (status >= 500) {
    return `Gemini is having trouble (${status}). Try again in a moment.`
  }
  return said ?? `The AI service said ${status}. Try again.`
}

/** One error for the whole app: the API's words when it has them. */
async function fail(response: Response): Promise<Error> {
  const body = (await response.json().catch(() => null)) as GeminiError | null
  return new Error(errorMessage(response.status, body))
}

/**
 * A 404 that names another model. The choice moves at once, so the next ask
 * works without a stop in Settings.
 */
export class ModelSwitchError extends Error {
  readonly model: string

  constructor(model: string) {
    super(`Gemini suggests ${model} instead. The AI now uses it. Ask again.`)
    this.name = 'ModelSwitchError'
    this.model = model
  }
}

/** A failed ask, with the model remembered when the API says it is not there. */
async function failModel(response: Response, model: string): Promise<Error> {
  if (response.status !== 404) return fail(response)
  const body = (await response.json().catch(() => null)) as GeminiError | null
  rememberUnavailableModel(model)
  const hint = suggestion(body)
  // A model that is not there names its replacement: take that one now.
  if (hint && hint !== model) {
    saveAiSettings({ ...loadAiSettings(), model: hint })
    return new ModelSwitchError(hint)
  }
  return new Error(errorMessage(response.status, body))
}

/** The ask did not start in time. A busy model is the common cause. */
class SlowAsk extends Error {
  constructor() {
    super('The AI call took too long. Try again.')
    this.name = 'SlowAsk'
  }
}

/** The errors the browser throws when the request never reaches Google. */
function networkError(failure: unknown): Error {
  // Stopping a slow ask raises TimeoutError; a cancelled one raises AbortError.
  if (failure instanceof Error && (failure.name === 'TimeoutError' || failure.name === 'AbortError')) {
    return new SlowAsk()
  }
  return new Error('Cannot reach Gemini from this device. Check the internet and try again.')
}

/**
 * Posts one ask. Flash models can spend a long time thinking, so thinking is
 * turned off; a model that refuses that setting gets the same ask without it.
 */
async function generate(
  key: string,
  model: string,
  body: (thinking: boolean) => unknown,
  timeoutMs: number,
): Promise<Response> {
  const post = async (thinking: boolean) => {
    try {
      return await fetch(`${API_ROOT}/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify(body(thinking)),
        signal: AbortSignal.timeout(timeoutMs),
      })
    } catch (failure) {
      throw networkError(failure)
    }
  }
  const first = await post(true)
  if (first.status !== 400) return first
  const said = (await first.clone().json().catch(() => null)) as GeminiError | null
  // A bad key fails the same way twice. Anything else may be a model that
  // does not take the thinking setting, so the same ask goes once more
  // without it. Some models only say "invalid argument" for that.
  if (/api[_ ]?key/i.test(said?.error?.message ?? '')) return first
  await first.body?.cancel()
  return post(false)
}

/** Asks Gemini for the text of a reply, and ignores the model's thinking notes. */
function replyText(reply: GeminiReply): string {
  if (reply.promptFeedback?.blockReason) {
    throw new Error(`The AI blocked this ask (${reply.promptFeedback.blockReason}). Try other words.`)
  }
  const candidate = reply.candidates?.[0]
  const text =
    candidate?.content?.parts
      ?.filter((part) => part.thought !== true)
      .map((part) => part.text ?? '')
      .join('') ?? ''
  if (text.trim() === '') {
    if (candidate?.finishReason === 'MAX_TOKENS') {
      throw new Error('The AI ran out of room. Ask for a shorter script.')
    }
    if (candidate?.finishReason === 'SAFETY') {
      throw new Error('The AI blocked this ask. Try other words.')
    }
    throw new Error('The AI sent no code. Try a simpler ask.')
  }
  return text
}

/** The models this key can write text with, from the live Gemini list. */
/** Models that never write code text: pictures, speech, music and side tools. */
const NOT_CODE = /tts|image|lyria|transcribe|robotics|computer-use|deep-research|antigravity|embedding|gemma|nano-banana/i

/** The three aliases lead the picker; the newest version follows them. */
function rankModel(id: string): number {
  if (id === 'gemini-flash-latest') return 4000
  if (id === 'gemini-pro-latest') return 3900
  if (id === 'gemini-flash-lite-latest') return 3800
  const version = Number(id.match(/^gemini-(\d+(?:\.\d+)?)/)?.[1] ?? 0)
  return version * 100
}

/** The models this key can write text with, newest first. */
export async function listModels(key: string): Promise<AiModel[]> {
  let response: Response
  try {
    response = await fetch(`${API_ROOT}/models?pageSize=200`, {
      headers: { 'x-goog-api-key': key },
      signal: AbortSignal.timeout(45_000),
    })
  } catch (failure) {
    throw networkError(failure)
  }
  if (!response.ok) throw await fail(response)
  const body = (await response.json()) as {
    models?: { name?: string; displayName?: string; supportedGenerationMethods?: string[] }[]
  }
  const models = (body.models ?? [])
    .filter(
      (model) =>
        typeof model.name === 'string' &&
        (model.supportedGenerationMethods ?? []).includes('generateContent'),
    )
    .map((model) => ({
      id: (model.name ?? '').replace(/^models\//, ''),
      label: model.displayName ?? (model.name ?? '').replace(/^models\//, ''),
    }))
    .filter((model) => model.id !== '' && !NOT_CODE.test(model.id))
    .sort((a, b) => rankModel(b.id) - rankModel(a.id))
  if (models.length === 0) {
    throw new Error('This key sees no models that write text. Check it in Google AI Studio.')
  }
  return models
}

/** Sends one tiny ask, so Settings can say if the key and model work. */
export async function testAiKey(key: string, model: string): Promise<void> {
  const response = await generate(
    key,
    model,
    (thinking) => ({
      contents: [{ role: 'user', parts: [{ text: 'Reply with the word ready.' }] }],
      generationConfig: {
        maxOutputTokens: 256,
        ...(thinking ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
      },
    }),
    90_000,
  )
  if (!response.ok) throw await failModel(response, model)
  forgetUnavailableModel(model)
  await response.body?.cancel()
}

type Ask = {
  prompt: string
  key: string
  model: string
  script: ScriptItem
  parts: Part[]
  /** Called when a busy model made the app take another free model. */
  onSwitch?: (model: string) => void
}

/** Busy (5xx) or over the limit (429): another model may answer right now. */
function isBusy(status: number): boolean {
  return status === 429 || status >= 500
}

/** Free models that exist under a stable name. They need no list call. */
const FREE_FALLBACKS = ['gemini-flash-latest', 'gemini-flash-lite-latest']
/** One fallback model gets this long to start an answer. */
const FALLBACK_TIMEOUT = 20_000
/** The whole chain stops after this, so the sheet never works for minutes. */
const FALLBACK_BUDGET = 45_000
/** Less time than this is not worth one more try. */
const MIN_FALLBACK_TIME = 5_000

/** The free models this key can still use, best first, without the busy one. */
function freeFallbacks(current: string): string[] {
  const marked = loadUnavailableModels()
  return FREE_FALLBACKS.filter((id) => id !== current && !marked.includes(id))
}

/** Reads the code from one good reply, and clears an old 404 mark. */
async function readCode(response: Response, model: string): Promise<string> {
  forgetUnavailableModel(model)
  const code = stripCodeFences(replyText((await response.json()) as GeminiReply))
  if (code.trim() === '') throw new Error('The AI sent no code. Try a simpler ask.')
  return code
}

/** No free model answered in time: say so, and give the one next step. */
function busyError(status: number, tried: number): Error {
  const named = `${tried} free ${tried === 1 ? 'model' : 'models'}`
  if (status === 429) {
    return new Error(
      `Too many asks for this key${tried > 0 ? `, and ${named} did not answer` : ''}. Try again in a minute.`,
    )
  }
  if (status === 400) {
    return new Error('No free model took this ask. Open Settings and pick another model.')
  }
  return new Error(
    `The AI is busy${tried > 0 ? `: ${named} did not answer` : ''}. Try again in a minute.`,
  )
}

/** Asks Gemini for the script and returns plain Luau code. */
export async function askStudioAi({
  prompt,
  key,
  model,
  script,
  parts,
  onSwitch,
}: Ask): Promise<string> {
  const names = parts.map((part) => part.name).slice(0, 40)
  const context =
    `Script: ${script.name} (${script.kind}). ` +
    `Workspace parts: ${names.length > 0 ? names.join(', ') : 'none'}.`
  const body = (thinking: boolean) => ({
    systemInstruction: { parts: [{ text: SYSTEM }] },
    contents: [{ role: 'user', parts: [{ text: `${context}\nTask: ${prompt.trim()}` }] }],
    generationConfig: {
      temperature: 0.35,
      maxOutputTokens: 8192,
      ...(thinking ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
    },
  })
  const ask = (target: string, timeoutMs: number) => generate(key, target, body, timeoutMs)

  const response = await ask(model, 120_000)
  if (response.ok) return readCode(response, model)
  if (!isBusy(response.status)) throw await failModel(response, model)
  await response.body?.cancel().catch(() => {})

  // Busy or over the limit: another free model answers, so the ask still works.
  // Each try is short and the whole chain has a deadline, so a busy day does
  // not leave the sheet on "Working…" for minutes.
  const deadline = Date.now() + FALLBACK_BUDGET
  let status = response.status
  let tried = 0
  for (const target of freeFallbacks(model)) {
    const left = deadline - Date.now()
    if (left < MIN_FALLBACK_TIME) break
    tried += 1
    let retried: Response
    try {
      retried = await ask(target, Math.min(FALLBACK_TIMEOUT, left))
    } catch (failure) {
      // A model that does not start in time leaves the rest of the budget.
      if (failure instanceof SlowAsk) continue
      throw failure
    }
    if (retried.ok) {
      saveAiSettings({ ...loadAiSettings(), model: target })
      onSwitch?.(target)
      return readCode(retried, target)
    }
    // A model that is not there is marked, and the next one is tried.
    if (retried.status === 404) {
      rememberUnavailableModel(target)
      await retried.body?.cancel().catch(() => {})
      continue
    }
    // Busy, or this model does not take the ask: the next free one may.
    if (!isBusy(retried.status) && retried.status !== 400) throw await fail(retried)
    status = retried.status
    await retried.body?.cancel().catch(() => {})
  }
  throw busyError(status, tried)
}

/** A reply can still arrive in a fence; show only the code inside it. */
export function stripCodeFences(text: string): string {
  const trimmed = text.trim()
  const whole = trimmed.match(/^```[a-zA-Z0-9_-]*\s*\n([\s\S]*?)\n?```$/)
  if (whole) return whole[1].trim()
  // Some replies put a fence under one line of prose, or leave it unclosed.
  const any = trimmed.match(/```[a-zA-Z0-9_-]*\s*\n([\s\S]*?)(?:\n?```|$)/)
  return (any?.[1] ?? trimmed).trim()
}
