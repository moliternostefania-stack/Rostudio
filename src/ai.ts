import type { Part, ScriptItem } from './types'

/** The key stays on this device; it is never saved with a place or baked into the app. */
const KEY_STORAGE = 'rostudio.aiKey'
const MODEL = 'gemini-flash-latest'
const ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`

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
  try {
    localStorage.setItem(KEY_STORAGE, key.trim())
  } catch {
    // Storage can be blocked; the key still works for this session.
  }
}

type Ask = {
  prompt: string
  key: string
  script: ScriptItem
  parts: Part[]
}

type GeminiReply = {
  candidates?: { content?: { parts?: { text?: string }[] } }[]
}

/** Asks Studio AI for the script and returns plain Luau code. */
export async function askStudioAi({ prompt, key, script, parts }: Ask): Promise<string> {
  const names = parts.map((part) => part.name).slice(0, 40)
  const context =
    `Script: ${script.name} (${script.kind}). ` +
    `Workspace parts: ${names.length > 0 ? names.join(', ') : 'none'}.`
  const response = await fetch(ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': key,
    },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM }] },
      contents: [
        { role: 'user', parts: [{ text: `${context}\nTask: ${prompt.trim()}` }] },
      ],
      generationConfig: { temperature: 0.35, maxOutputTokens: 2048 },
    }),
  })

  if (!response.ok) {
    let message = `The AI service said ${response.status}. Try again.`
    const body = (await response.json().catch(() => null)) as
      | { error?: { message?: string } }
      | null
    if (typeof body?.error?.message === 'string' && body.error.message.trim() !== '') {
      message = body.error.message
    }
    throw new Error(message)
  }

  const reply = (await response.json()) as GeminiReply
  const text =
    reply.candidates?.[0]?.content?.parts
      ?.map((part) => part.text ?? '')
      .join('') ?? ''
  const code = stripCodeFences(text)
  if (code.trim() === '') throw new Error('The AI sent no code. Try a simpler ask.')
  return code
}

/** A reply can still arrive in a fence; show only the code inside it. */
export function stripCodeFences(text: string): string {
  const trimmed = text.trim()
  const fenced = trimmed.match(/^```[a-zA-Z0-9_-]*\s*\n([\s\S]*?)\n?```$/)
  return (fenced?.[1] ?? trimmed).trim()
}
