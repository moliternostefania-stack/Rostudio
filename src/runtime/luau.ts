/**
 * A small Luau interpreter for Play test scripts.
 *
 * It runs the parts of Luau that scripts in Rostudio use: values, tables,
 * functions, loops, conditions, events, `task.wait` and `task.spawn`. It is a
 * tree-walking interpreter, so a script yields at `task.wait` and a tight loop
 * stops with an error instead of freezing the phone.
 */

export class LuauError extends Error {
  line?: number

  constructor(message: string, line?: number) {
    super(message)
    this.name = 'LuauError'
    this.line = line
  }
}

/** Thrown by a host when Play test stops. It is never shown as a script error. */
export class StopScript extends Error {
  constructor() {
    super('Play test stopped')
    this.name = 'StopScript'
  }
}

export type LuaKey = number | string | boolean | LuaTable | LuaNative | LuaClosure | LuaObject
export type LuaValue = undefined | LuaKey

export interface LuaObject {
  luaGet(key: string, interp: LuauInterpreter): LuaValue | Promise<LuaValue>
  luaSet?(key: string, value: LuaValue, interp: LuauInterpreter): void | Promise<void>
  luaToString?(): string
  luaType?(): string
  /** Handles arithmetic for host values such as Vector3 and CFrame. */
  luaArith?(op: string, other: LuaValue): LuaValue
  luaUnary?(op: string): LuaValue
  luaEquals?(other: LuaValue): boolean | undefined
}

export type NativeFn = (
  args: LuaValue[],
  interp: LuauInterpreter,
  line: number,
) => LuaValue[] | Promise<LuaValue[]>

export class LuaNative {
  constructor(
    public name: string,
    public fn: NativeFn,
  ) {}

  luaToString(): string {
    return `function: ${this.name}`
  }
}

export const native = (name: string, fn: NativeFn): LuaNative => new LuaNative(name, fn)

export class LuaClosure {
  constructor(
    public params: string[],
    public body: Stmt[],
    public env: Env,
    public name?: string,
  ) {}

  luaToString(): string {
    return `function: ${this.name ?? 'anonymous'}`
  }
}

export class LuaTable implements LuaObject {
  private entries = new Map<LuaKey, LuaValue>()

  get(key: LuaValue): LuaValue {
    if (key === undefined) return undefined
    return this.entries.get(key)
  }

  set(key: LuaValue, value: LuaValue): void {
    if (key === undefined) throw new LuauError('table index is nil')
    if (value === undefined) this.entries.delete(key)
    else this.entries.set(key, value)
  }

  with(entries: Record<string, LuaValue>): this {
    for (const [key, value] of Object.entries(entries)) this.set(key, value)
    return this
  }

  length(): number {
    let count = 0
    while (this.entries.has(count + 1)) count += 1
    return count
  }

  keys(): LuaKey[] {
    return [...this.entries.keys()]
  }

  next(key: LuaValue): [LuaKey, LuaValue] | null {
    const keys = this.keys()
    if (key === undefined) {
      const first = keys[0]
      if (first === undefined) return null
      return [first, this.entries.get(first) as LuaValue]
    }
    const index = keys.indexOf(key)
    if (index < 0 || index + 1 >= keys.length) return null
    const next = keys[index + 1]
    return [next, this.entries.get(next) as LuaValue]
  }

  array(): LuaValue[] {
    const values: LuaValue[] = []
    for (let index = 1; index <= this.length(); index += 1) {
      values.push(this.get(index))
    }
    return values
  }

  luaGet(key: string): LuaValue {
    return this.get(key)
  }

  luaSet(key: string, value: LuaValue): void {
    this.set(key, value)
  }

  luaToString(): string {
    return `table: 0x${Math.abs(this.entries.size * 2654435761).toString(16).slice(0, 6)}`
  }

  luaType(): string {
    return 'table'
  }
}

class Env {
  private vars = new Map<string, LuaValue>()

  constructor(private parent: Env | null = null) {}

  declare(name: string, value: LuaValue): void {
    this.vars.set(name, value)
  }

  get(name: string): LuaValue {
    if (this.vars.has(name)) return this.vars.get(name)
    return this.parent?.get(name)
  }

  set(name: string, value: LuaValue): void {
    let env: Env | null = this
    while (env) {
      if (env.vars.has(name)) {
        env.vars.set(name, value)
        return
      }
      env = env.parent
    }
    this.root().vars.set(name, value)
  }

  private root(): Env {
    let env: Env = this
    while (env.parent) env = env.parent
    return env
  }
}

// ---------- tokens ----------

type TokenType = 'name' | 'keyword' | 'number' | 'string' | 'symbol' | 'eof'

type Token = {
  type: TokenType
  value: string
  number?: number
  line: number
}

const KEYWORDS = new Set([
  'and',
  'break',
  'continue',
  'do',
  'else',
  'elseif',
  'end',
  'false',
  'for',
  'function',
  'if',
  'in',
  'local',
  'nil',
  'not',
  'or',
  'repeat',
  'return',
  'then',
  'true',
  'until',
  'while',
])

const SYMBOLS = [
  '...',
  '..',
  '==',
  '~=',
  '<=',
  '>=',
  '//',
  '+',
  '-',
  '*',
  '/',
  '%',
  '^',
  '#',
  '<',
  '>',
  '=',
  '(',
  ')',
  '{',
  '}',
  '[',
  ']',
  ';',
  ':',
  ',',
  '.',
]

function tokenize(source: string): Token[] {
  const tokens: Token[] = []
  let index = 0
  let line = 1

  const fail = (message: string): never => {
    throw new LuauError(message, line)
  }

  const longBracket = (): string | null => {
    if (source[index] !== '[') return null
    let cursor = index + 1
    let equals = ''
    while (source[cursor] === '=') {
      equals += '='
      cursor += 1
    }
    if (source[cursor] !== '[') return null
    return equals
  }

  const readLongString = (equals: string): string => {
    index += equals.length + 2
    if (source[index] === '\n') {
      index += 1
      line += 1
    }
    const close = `]${equals}]`
    const end = source.indexOf(close, index)
    if (end < 0) fail('Unfinished long string')
    const text = source.slice(index, end)
    line += (text.match(/\n/g) ?? []).length
    index = end + close.length
    return text
  }

  while (index < source.length) {
    const char = source[index]

    if (char === '\n') {
      line += 1
      index += 1
      continue
    }
    if (char === ' ' || char === '\t' || char === '\r' || char === '\f' || char === '\v') {
      index += 1
      continue
    }

    if (char === '-' && source[index + 1] === '-') {
      index += 2
      const equals = longBracket()
      if (equals !== null) {
        const start = index
        readLongString(equals)
        // The line counter already advanced; only comments are discarded.
        if (source.slice(start, start + 2) === '--') {
          // Still a comment, nothing to keep.
        }
      } else {
        while (index < source.length && source[index] !== '\n') index += 1
      }
      continue
    }

    const startLine = line

    if (/[A-Za-z_]/.test(char)) {
      let end = index + 1
      while (end < source.length && /[A-Za-z0-9_]/.test(source[end])) end += 1
      const word = source.slice(index, end)
      tokens.push({ type: KEYWORDS.has(word) ? 'keyword' : 'name', value: word, line: startLine })
      index = end
      continue
    }

    if (/[0-9]/.test(char) || (char === '.' && /[0-9]/.test(source[index + 1] ?? ''))) {
      const rest = source.slice(index)
      const match = rest.match(/^0[xX][0-9a-fA-F]+|^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/)
      if (!match) fail('Invalid number')
      const text = match![0]
      const number = /^0[xX]/.test(text) ? parseInt(text, 16) : Number(text)
      tokens.push({ type: 'number', value: text, number, line: startLine })
      index += text.length
      continue
    }

    if (char === '"' || char === "'") {
      const quote = char
      index += 1
      let value = ''
      let closed = false
      while (index < source.length) {
        const current = source[index]
        if (current === quote) {
          index += 1
          closed = true
          break
        }
        if (current === '\n') fail('Unfinished string')
        if (current === '\\') {
          index += 1
          const escaped = source[index]
          if (escaped === undefined) fail('Unfinished string')
          const simple: Record<string, string> = {
            n: '\n',
            t: '\t',
            r: '\r',
            a: '\x07',
            b: '\b',
            f: '\f',
            v: '\v',
            '\\': '\\',
            '"': '"',
            "'": "'",
            '\n': '\n',
          }
          if (escaped in simple) {
            value += simple[escaped]
            if (escaped === '\n') line += 1
            index += 1
            continue
          }
          if (escaped === 'z') {
            index += 1
            while (index < source.length && /\s/.test(source[index])) {
              if (source[index] === '\n') line += 1
              index += 1
            }
            continue
          }
          if (escaped === 'x') {
            const hex = source.slice(index + 1, index + 3)
            if (!/^[0-9a-fA-F]{2}$/.test(hex)) fail('Invalid escape sequence')
            value += String.fromCharCode(parseInt(hex, 16))
            index += 3
            continue
          }
          if (/[0-9]/.test(escaped)) {
            let digits = escaped
            index += 1
            while (digits.length < 3 && /[0-9]/.test(source[index] ?? '')) {
              digits += source[index]
              index += 1
            }
            value += String.fromCharCode(Number(digits))
            continue
          }
          value += escaped
          index += 1
          continue
        }
        value += current
        index += 1
      }
      if (!closed) fail('Unfinished string')
      tokens.push({ type: 'string', value, line: startLine })
      continue
    }

    if (char === '[') {
      const equals = longBracket()
      if (equals !== null) {
        const value = readLongString(equals)
        tokens.push({ type: 'string', value, line: startLine })
        continue
      }
    }

    const symbol = SYMBOLS.find((candidate) => source.startsWith(candidate, index))
    if (!symbol) fail(`Unexpected character '${char}'`)
    tokens.push({ type: 'symbol', value: symbol as string, line: startLine })
    index += (symbol as string).length
  }

  tokens.push({ type: 'eof', value: '', line })
  return tokens
}

// ---------- syntax tree ----------

type Expr =
  | { type: 'Nil'; line: number }
  | { type: 'Bool'; value: boolean; line: number }
  | { type: 'Number'; value: number; line: number }
  | { type: 'String'; value: string; line: number }
  | { type: 'Name'; name: string; line: number }
  | { type: 'Unary'; op: string; expr: Expr; line: number }
  | { type: 'Binary'; op: string; left: Expr; right: Expr; line: number }
  | { type: 'Index'; object: Expr; key: Expr; line: number }
  | { type: 'Call'; fn: Expr; args: Expr[]; line: number }
  | { type: 'MethodCall'; object: Expr; method: string; args: Expr[]; line: number }
  | { type: 'Table'; fields: TableField[]; line: number }
  | { type: 'Function'; params: string[]; body: Stmt[]; line: number }

type TableField =
  | { kind: 'list'; value: Expr }
  | { kind: 'name'; name: string; value: Expr }
  | { kind: 'key'; key: Expr; value: Expr }

type Stmt =
  | { type: 'Local'; names: string[]; values: Expr[]; line: number }
  | { type: 'LocalFunction'; name: string; fn: Expr & { type: 'Function' }; line: number }
  | { type: 'FunctionDecl'; target: Expr; fn: Expr & { type: 'Function' }; line: number }
  | { type: 'Assign'; targets: Expr[]; values: Expr[]; line: number }
  | { type: 'ExprStmt'; expr: Expr; line: number }
  | { type: 'Do'; body: Stmt[]; line: number }
  | { type: 'While'; condition: Expr; body: Stmt[]; line: number }
  | { type: 'Repeat'; body: Stmt[]; condition: Expr; line: number }
  | { type: 'If'; branches: { condition: Expr; body: Stmt[] }[]; otherwise: Stmt[]; line: number }
  | {
      type: 'NumericFor'
      name: string
      start: Expr
      stop: Expr
      step?: Expr
      body: Stmt[]
      line: number
    }
  | { type: 'GenericFor'; names: string[]; exprs: Expr[]; body: Stmt[]; line: number }
  | { type: 'Return'; values: Expr[]; line: number }
  | { type: 'Break'; line: number }
  | { type: 'Continue'; line: number }

const BLOCK_END = new Set(['end', 'else', 'elseif', 'until'])

class Parser {
  private at = 0

  constructor(private tokens: Token[]) {}

  private peek(offset = 0): Token {
    return this.tokens[Math.min(this.at + offset, this.tokens.length - 1)]
  }

  private check(value: string): boolean {
    return this.peek().value === value
  }

  private checkType(type: TokenType): boolean {
    return this.peek().type === type
  }

  private advance(): Token {
    const token = this.peek()
    if (this.at < this.tokens.length - 1) this.at += 1
    return token
  }

  private match(value: string): boolean {
    if (!this.check(value)) return false
    this.advance()
    return true
  }

  private fail(message: string, token = this.peek()): never {
    throw new LuauError(`${message} near '${token.value || 'end of script'}'`, token.line)
  }

  private expect(value: string): Token {
    if (!this.check(value)) this.fail(`'${value}' expected`)
    return this.advance()
  }

  private expectName(): Token {
    if (!this.checkType('name')) this.fail('Name expected')
    return this.advance()
  }

  parseChunk(): Stmt[] {
    const body = this.parseBlock()
    if (!this.checkType('eof')) this.fail('Unexpected text')
    return body
  }

  private parseBlock(): Stmt[] {
    const body: Stmt[] = []
    while (!this.checkType('eof') && !(this.checkType('keyword') && BLOCK_END.has(this.peek().value))) {
      body.push(this.parseStatement())
    }
    return body
  }

  private parseStatement(): Stmt {
    const token = this.peek()
    if (token.type === 'keyword') {
      if (token.value === 'local') {
        this.advance()
        if (this.match('function')) {
          const nameToken = this.expectName()
          const fn = this.parseFunctionBody(nameToken.line)
          return {
            type: 'LocalFunction',
            name: nameToken.value,
            fn: fn as Expr & { type: 'Function' },
            line: token.line,
          }
        }
        const names = [this.expectName().value]
        while (this.match(',')) names.push(this.expectName().value)
        const values = this.match('=') ? this.parseExprList() : []
        return { type: 'Local', names, values, line: token.line }
      }
      if (token.value === 'function') {
        this.advance()
        const name = this.parseFunctionName()
        const fn = this.parseFunctionBody(token.line, name.method)
        return {
          type: 'FunctionDecl',
          target: name.target,
          fn: fn as Expr & { type: 'Function' },
          line: token.line,
        }
      }
      if (token.value === 'do') {
        this.advance()
        const body = this.parseBlock()
        this.expect('end')
        return { type: 'Do', body, line: token.line }
      }
      if (token.value === 'while') {
        this.advance()
        const condition = this.parseExpr()
        this.expect('do')
        const body = this.parseBlock()
        this.expect('end')
        return { type: 'While', condition, body, line: token.line }
      }
      if (token.value === 'repeat') {
        this.advance()
        const body = this.parseBlock()
        this.expect('until')
        const condition = this.parseExpr()
        return { type: 'Repeat', body, condition, line: token.line }
      }
      if (token.value === 'if') return this.parseIf()
      if (token.value === 'for') return this.parseFor()
      if (token.value === 'return') {
        this.advance()
        const values =
          this.checkType('eof') ||
          this.check(';') ||
          (this.peek().type === 'keyword' && BLOCK_END.has(this.peek().value))
            ? []
            : this.parseExprList()
        this.match(';')
        return { type: 'Return', values, line: token.line }
      }
      if (token.value === 'break') {
        this.advance()
        return { type: 'Break', line: token.line }
      }
      if (token.value === 'continue') {
        this.advance()
        return { type: 'Continue', line: token.line }
      }
    }
    return this.parseExprStatement()
  }

  private parseFunctionName(): { target: Expr; method: boolean } {
    const first = this.expectName()
    let target: Expr = { type: 'Name', name: first.value, line: first.line }
    while (this.match('.')) {
      const key = this.expectName()
      target = {
        type: 'Index',
        object: target,
        key: { type: 'String', value: key.value, line: key.line },
        line: key.line,
      }
    }
    if (this.match(':')) {
      const key = this.expectName()
      target = {
        type: 'Index',
        object: target,
        key: { type: 'String', value: key.value, line: key.line },
        line: key.line,
      }
      return { target, method: true }
    }
    return { target, method: false }
  }

  private parseFunctionBody(line: number, method = false): Expr {
    this.expect('(')
    const params: string[] = method ? ['self'] : []
    if (!this.check(')')) {
      if (this.check('...')) this.fail('Vararg functions are not supported')
      params.push(this.expectName().value)
      while (this.match(',')) {
        if (this.check('...')) this.fail('Vararg functions are not supported')
        params.push(this.expectName().value)
      }
    }
    this.expect(')')
    const body = this.parseBlock()
    this.expect('end')
    return { type: 'Function', params, body, line }
  }

  private parseIf(): Stmt {
    const line = this.expect('if').line
    const branches: { condition: Expr; body: Stmt[] }[] = []
    const firstCondition = this.parseExpr()
    this.expect('then')
    branches.push({ condition: firstCondition, body: this.parseBlock() })
    while (this.match('elseif')) {
      const condition = this.parseExpr()
      this.expect('then')
      branches.push({ condition, body: this.parseBlock() })
    }
    const otherwise = this.match('else') ? this.parseBlock() : []
    this.expect('end')
    return { type: 'If', branches, otherwise, line }
  }

  private parseFor(): Stmt {
    const line = this.expect('for').line
    const first = this.expectName().value
    if (this.match('=')) {
      const start = this.parseExpr()
      this.expect(',')
      const stop = this.parseExpr()
      const step = this.match(',') ? this.parseExpr() : undefined
      this.expect('do')
      const body = this.parseBlock()
      this.expect('end')
      return { type: 'NumericFor', name: first, start, stop, step, body, line }
    }
    const names = [first]
    while (this.match(',')) names.push(this.expectName().value)
    this.expect('in')
    const exprs = this.parseExprList()
    this.expect('do')
    const body = this.parseBlock()
    this.expect('end')
    return { type: 'GenericFor', names, exprs, body, line }
  }

  private parseExprStatement(): Stmt {
    const line = this.peek().line
    const first = this.parseSuffixed()
    if (this.check('=') || this.check(',')) {
      const targets = [first]
      while (this.match(',')) targets.push(this.parseSuffixed())
      this.expect('=')
      const values = this.parseExprList()
      for (const target of targets) {
        if (target.type !== 'Name' && target.type !== 'Index') {
          throw new LuauError('Cannot assign to this value', target.line)
        }
      }
      return { type: 'Assign', targets, values, line }
    }
    if (first.type !== 'Call' && first.type !== 'MethodCall') {
      throw new LuauError('Unexpected expression as a statement', line)
    }
    return { type: 'ExprStmt', expr: first, line }
  }

  private parseExprList(): Expr[] {
    const values = [this.parseExpr()]
    while (this.match(',')) values.push(this.parseExpr())
    return values
  }

  private parseExpr(): Expr {
    return this.parseSubExpr(1)
  }

  private parseSubExpr(minPrecedence: number): Expr {
    let left: Expr
    const token = this.peek()
    if (this.check('-') || this.check('#') || this.check('not')) {
      this.advance()
      left = {
        type: 'Unary',
        op: token.value,
        expr: this.parseSubExpr(7),
        line: token.line,
      }
    } else {
      left = this.parseSuffixed()
    }

    const precedence: Record<string, number> = {
      or: 1,
      and: 2,
      '==': 3,
      '~=': 3,
      '<': 3,
      '<=': 3,
      '>': 3,
      '>=': 3,
      '..': 4,
      '+': 5,
      '-': 5,
      '*': 6,
      '/': 6,
      '//': 6,
      '%': 6,
      '^': 8,
    }
    const rightAssociative = new Set(['..', '^'])

    while (true) {
      const opToken = this.peek()
      const level = precedence[opToken.value]
      if (level === undefined || level < minPrecedence) break
      this.advance()
      const right = this.parseSubExpr(rightAssociative.has(opToken.value) ? level : level + 1)
      left = { type: 'Binary', op: opToken.value, left, right, line: opToken.line }
    }
    return left
  }

  private parseSimple(): Expr {
    const token = this.peek()
    if (token.type === 'number') {
      this.advance()
      return { type: 'Number', value: token.number as number, line: token.line }
    }
    if (token.type === 'string') {
      this.advance()
      return { type: 'String', value: token.value, line: token.line }
    }
    if (this.match('nil')) return { type: 'Nil', line: token.line }
    if (this.match('true')) return { type: 'Bool', value: true, line: token.line }
    if (this.match('false')) return { type: 'Bool', value: false, line: token.line }
    if (token.type === 'name') {
      this.advance()
      return { type: 'Name', name: token.value, line: token.line }
    }
    if (this.match('(')) {
      const value = this.parseExpr()
      this.expect(')')
      return value
    }
    if (token.value === '{') return this.parseTable()
    if (this.match('function')) return this.parseFunctionBody(token.line)
    this.fail('Unexpected symbol')
  }

  private parseTable(): Expr {
    const line = this.expect('{').line
    const fields: TableField[] = []
    while (!this.check('}')) {
      if (this.match('[')) {
        const key = this.parseExpr()
        this.expect(']')
        this.expect('=')
        fields.push({ kind: 'key', key, value: this.parseExpr() })
      } else if (this.checkType('name') && this.peek(1).value === '=') {
        const name = this.advance().value
        this.advance()
        fields.push({ kind: 'name', name, value: this.parseExpr() })
      } else {
        fields.push({ kind: 'list', value: this.parseExpr() })
      }
      if (!this.match(',') && !this.match(';')) break
    }
    this.expect('}')
    return { type: 'Table', fields, line }
  }

  private parseSuffixed(): Expr {
    let expr = this.parseSimple()
    while (true) {
      if (this.match('.')) {
        const key = this.expectName()
        expr = {
          type: 'Index',
          object: expr,
          key: { type: 'String', value: key.value, line: key.line },
          line: key.line,
        }
        continue
      }
      if (this.match('[')) {
        const key = this.parseExpr()
        const line = this.expect(']').line
        expr = { type: 'Index', object: expr, key, line }
        continue
      }
      if (this.match(':')) {
        const method = this.expectName()
        const args = this.parseCallArgs()
        expr = { type: 'MethodCall', object: expr, method: method.value, args, line: method.line }
        continue
      }
      if (this.check('(') || this.check('{') || this.checkType('string')) {
        const args = this.parseCallArgs()
        expr = { type: 'Call', fn: expr, args, line: expr.line }
        continue
      }
      break
    }
    return expr
  }

  private parseCallArgs(): Expr[] {
    if (this.match('(')) {
      const args = this.check(')') ? [] : this.parseExprList()
      this.expect(')')
      return args
    }
    if (this.check('{')) return [this.parseTable()]
    if (this.checkType('string')) {
      const token = this.advance()
      return [{ type: 'String', value: token.value, line: token.line }]
    }
    this.fail("Function arguments expected")
  }
}

// ---------- control flow ----------

class BreakSignal {}
class ContinueSignal {}
class ReturnSignal {
  constructor(public values: LuaValue[]) {}
}

// ---------- values ----------

const numberText = (value: number): string => {
  if (Number.isNaN(value)) return 'nan'
  if (value === Infinity) return 'inf'
  if (value === -Infinity) return '-inf'
  if (Object.is(value, -0)) return '0'
  if (Number.isInteger(value)) return String(value)
  return String(Number(value.toPrecision(14)))
}

export function luaToString(value: LuaValue): string {
  if (value === undefined) return 'nil'
  if (typeof value === 'string') return value
  if (typeof value === 'number') return numberText(value)
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  return value.luaToString?.() ?? 'userdata'
}

const luaType = (value: LuaValue): string => {
  if (value === undefined) return 'nil'
  if (typeof value === 'number') return 'number'
  if (typeof value === 'string') return 'string'
  if (typeof value === 'boolean') return 'boolean'
  if (value instanceof LuaTable) return 'table'
  if (value instanceof LuaNative || value instanceof LuaClosure) return 'function'
  return value.luaType?.() ?? 'userdata'
}

const truthy = (value: LuaValue): boolean => value !== undefined && value !== false

const toNumber = (value: LuaValue, line: number, context: string): number => {
  if (typeof value === 'number') return value
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) {
    return Number(value)
  }
  throw new LuauError(
    `attempt to ${context} a ${value === undefined ? 'nil' : typeof value} value`,
    line,
  )
}

const isLuaObject = (value: LuaValue): value is LuaObject =>
  typeof value === 'object' && value !== null && 'luaGet' in value

export type InterpreterOptions = {
  /** Stop checks run on every statement, so Play test can stop a tight loop. */
  checkStop?: () => boolean
  /** Steps allowed without a yield; keeps a tight loop from freezing the phone. */
  maxSteps?: number
}

export class LuauInterpreter {
  private rootEnv: Env
  private steps = 0
  private maxSteps: number

  constructor(
    globals: Record<string, LuaValue>,
    private options: InterpreterOptions = {},
  ) {
    this.maxSteps = options.maxSteps ?? 30_000
    this.rootEnv = new Env()
    for (const [name, value] of Object.entries(globals)) this.rootEnv.declare(name, value)
  }

  /** Called after task.wait so the next slice of work gets a full step budget. */
  resetBudget(): void {
    this.steps = 0
  }

  stopped(): boolean {
    return this.options.checkStop?.() === true
  }

  async run(source: string): Promise<LuaValue[]> {
    const tokens = tokenize(source)
    const parser = new Parser(tokens)
    const body = parser.parseChunk()
    const env = new Env(this.rootEnv)
    try {
      await this.execBlock(body, env)
    } catch (error) {
      if (error instanceof ReturnSignal) return error.values
      throw error
    }
    return []
  }

  private step(line: number): void {
    if (this.stopped()) throw new StopScript()
    this.steps += 1
    if (this.steps > this.maxSteps) {
      throw new LuauError('Script ran too long without waiting. Add task.wait to loops.', line)
    }
  }

  private atLine(error: unknown, line: number): unknown {
    if (error instanceof StopScript) return error
    if (error instanceof LuauError) {
      if (error.line === undefined) error.line = line
      return error
    }
    if (!(error instanceof Error)) return error
    return new LuauError(error.message, line)
  }

  async call(fn: LuaValue, args: LuaValue[], line = 0): Promise<LuaValue[]> {
    if (fn instanceof LuaNative) {
      try {
        return await fn.fn(args, this, line)
      } catch (error) {
        throw this.atLine(error, line)
      }
    }
    if (fn instanceof LuaClosure) {
      const env = new Env(fn.env)
      fn.params.forEach((param, index) => env.declare(param, args[index]))
      try {
        await this.execBlock(fn.body, env)
      } catch (error) {
        if (error instanceof ReturnSignal) return error.values
        throw error
      }
      return []
    }
    throw new LuauError(`attempt to call a ${luaType(fn)} value`, line)
  }

  private async execBlock(body: Stmt[], env: Env): Promise<void> {
    for (const stmt of body) await this.execStmt(stmt, env)
  }

  private async execStmt(stmt: Stmt, env: Env): Promise<void> {
    try {
      await this.execStmtInner(stmt, env)
    } catch (error) {
      throw this.atLine(error, stmt.line)
    }
  }

  private async execStmtInner(stmt: Stmt, env: Env): Promise<void> {
    this.step(stmt.line)
    switch (stmt.type) {
      case 'Local': {
        const values = await this.evalExprList(stmt.values, env)
        stmt.names.forEach((name, index) => env.declare(name, values[index]))
        return
      }
      case 'LocalFunction': {
        env.declare(stmt.name, undefined)
        const fn = await this.evalExpr(stmt.fn, env)
        env.declare(stmt.name, fn)
        return
      }
      case 'FunctionDecl': {
        const fn = await this.evalExpr(stmt.fn, env)
        await this.assignTarget(stmt.target, fn, env, stmt.line)
        return
      }
      case 'Assign': {
        const values = await this.evalExprList(stmt.values, env)
        for (let index = 0; index < stmt.targets.length; index += 1) {
          await this.assignTarget(stmt.targets[index], values[index], env, stmt.line)
        }
        return
      }
      case 'ExprStmt': {
        const expr = stmt.expr
        if (expr.type === 'Call' || expr.type === 'MethodCall') {
          await this.evalMulti(expr, env)
        }
        return
      }
      case 'Do': {
        await this.execBlock(stmt.body, new Env(env))
        return
      }
      case 'While': {
        while (true) {
          this.step(stmt.line)
          if (!truthy(await this.evalExpr(stmt.condition, env))) break
          try {
            await this.execBlock(stmt.body, new Env(env))
          } catch (error) {
            if (error instanceof BreakSignal) break
            if (!(error instanceof ContinueSignal)) throw error
          }
        }
        return
      }
      case 'Repeat': {
        const scope = new Env(env)
        while (true) {
          this.step(stmt.line)
          try {
            await this.execBlock(stmt.body, scope)
          } catch (error) {
            if (error instanceof BreakSignal) break
            if (!(error instanceof ContinueSignal)) throw error
          }
          if (truthy(await this.evalExpr(stmt.condition, scope))) break
        }
        return
      }
      case 'If': {
        for (const branch of stmt.branches) {
          if (truthy(await this.evalExpr(branch.condition, env))) {
            await this.execBlock(branch.body, new Env(env))
            return
          }
        }
        if (stmt.otherwise.length > 0) await this.execBlock(stmt.otherwise, new Env(env))
        return
      }
      case 'NumericFor': {
        const start = toNumber(await this.evalExpr(stmt.start, env), stmt.line, 'use a number in')
        const stop = toNumber(await this.evalExpr(stmt.stop, env), stmt.line, 'use a number in')
        const step = stmt.step
          ? toNumber(await this.evalExpr(stmt.step, env), stmt.line, 'use a number in')
          : 1
        if (step === 0) throw new LuauError("'for' step is zero", stmt.line)
        const scope = new Env(env)
        scope.declare(stmt.name, start)
        for (let value = start; step > 0 ? value <= stop : value >= stop; value += step) {
          this.step(stmt.line)
          scope.declare(stmt.name, value)
          try {
            await this.execBlock(stmt.body, new Env(scope))
          } catch (error) {
            if (error instanceof BreakSignal) break
            if (!(error instanceof ContinueSignal)) throw error
          }
        }
        return
      }
      case 'GenericFor': {
        const results = await this.evalExprList(stmt.exprs, env)
        const iterator = results[0]
        const state = results[1]
        let control = results[2]
        const scope = new Env(env)
        while (true) {
          this.step(stmt.line)
          const values = await this.call(iterator, [state, control], stmt.line)
          if (values[0] === undefined) break
          control = values[0]
          scope.declare(stmt.names[0], values[0])
          for (let index = 1; index < stmt.names.length; index += 1) {
            scope.declare(stmt.names[index], values[index])
          }
          try {
            await this.execBlock(stmt.body, new Env(scope))
          } catch (error) {
            if (error instanceof BreakSignal) break
            if (!(error instanceof ContinueSignal)) throw error
          }
        }
        return
      }
      case 'Return': {
        throw new ReturnSignal(await this.evalExprList(stmt.values, env))
      }
      case 'Break': {
        throw new BreakSignal()
      }
      case 'Continue': {
        throw new ContinueSignal()
      }
    }
  }

  private async assignTarget(target: Expr, value: LuaValue, env: Env, line: number): Promise<void> {
    if (target.type === 'Name') {
      env.set(target.name, value)
      return
    }
    if (target.type === 'Index') {
      const object = await this.evalExpr(target.object, env)
      const key = await this.evalExpr(target.key, env)
      await this.setIndex(object, key, value, target.line ?? line)
      return
    }
    throw new LuauError('Cannot assign to this value', line)
  }

  private async evalExprList(exprs: Expr[], env: Env): Promise<LuaValue[]> {
    const values: LuaValue[] = []
    for (let index = 0; index < exprs.length; index += 1) {
      if (index === exprs.length - 1) values.push(...(await this.evalMulti(exprs[index], env)))
      else values.push(await this.evalExpr(exprs[index], env))
    }
    return values
  }

  private async evalMulti(expr: Expr, env: Env): Promise<LuaValue[]> {
    if (expr.type === 'Call') {
      try {
        const fn = await this.evalExpr(expr.fn, env)
        const args = await this.evalExprList(expr.args, env)
        return await this.call(fn, args, expr.line)
      } catch (error) {
        throw this.atLine(error, expr.line)
      }
    }
    if (expr.type === 'MethodCall') {
      try {
        const object = await this.evalExpr(expr.object, env)
        const fn = await this.getIndex(object, expr.method, expr.line)
        const args = await this.evalExprList(expr.args, env)
        return await this.call(fn, [object, ...args], expr.line)
      } catch (error) {
        throw this.atLine(error, expr.line)
      }
    }
    return [await this.evalExpr(expr, env)]
  }

  private evalExpr(expr: Expr, env: Env): Promise<LuaValue> {
    return this.evalExprWrapped(expr, env).catch((error: unknown) => {
      throw this.atLine(error, expr.line)
    })
  }

  private async evalExprWrapped(expr: Expr, env: Env): Promise<LuaValue> {
    switch (expr.type) {
      case 'Nil':
        return undefined
      case 'Bool':
        return expr.value
      case 'Number':
        return expr.value
      case 'String':
        return expr.value
      case 'Name':
        return env.get(expr.name)
      case 'Function':
        return new LuaClosure(expr.params, expr.body, env)
      case 'Table': {
        const table = new LuaTable()
        let listIndex = 1
        for (const field of expr.fields) {
          if (field.kind === 'list') {
            const value = await this.evalExpr(field.value, env)
            if (value !== undefined) table.set(listIndex, value)
            listIndex += 1
          } else if (field.kind === 'name') {
            const value = await this.evalExpr(field.value, env)
            if (value !== undefined) table.set(field.name, value)
          } else {
            const key = await this.evalExpr(field.key, env)
            const value = await this.evalExpr(field.value, env)
            if (key !== undefined) table.set(key, value)
          }
        }
        return table
      }
      case 'Index': {
        const object = await this.evalExpr(expr.object, env)
        const key = await this.evalExpr(expr.key, env)
        return this.getIndex(object, key, expr.line)
      }
      case 'Call':
      case 'MethodCall':
        return (await this.evalMulti(expr, env))[0]
      case 'Unary': {
        const value = await this.evalExpr(expr.expr, env)
        if (expr.op === 'not') return !truthy(value)
        if (expr.op === '-') {
          if (isLuaObject(value)) {
            const result = value.luaUnary?.('-')
            if (result !== undefined) return result
          }
          return -toNumber(value, expr.line, 'perform arithmetic on')
        }
        if (expr.op === '#') {
          if (typeof value === 'string') return value.length
          if (value instanceof LuaTable) return value.length()
          throw new LuauError(`attempt to get length of a ${luaType(value)} value`, expr.line)
        }
        throw new LuauError(`Unsupported unary operator '${expr.op}'`, expr.line)
      }
      case 'Binary': {
        if (expr.op === 'and') {
          const left = await this.evalExpr(expr.left, env)
          return truthy(left) ? this.evalExpr(expr.right, env) : left
        }
        if (expr.op === 'or') {
          const left = await this.evalExpr(expr.left, env)
          return truthy(left) ? left : this.evalExpr(expr.right, env)
        }
        const left = await this.evalExpr(expr.left, env)
        const right = await this.evalExpr(expr.right, env)
        return this.binary(expr.op, left, right, expr.line)
      }
    }
  }

  private binary(op: string, left: LuaValue, right: LuaValue, line: number): LuaValue {
    if (op === '..') {
      const valid = (value: LuaValue) => typeof value === 'string' || typeof value === 'number'
      if (!valid(left) || !valid(right)) {
        throw new LuauError(
          `attempt to concatenate a ${luaType(valid(left) ? right : left)} value`,
          line,
        )
      }
      return luaToString(left) + luaToString(right)
    }

    if (op === '==') return this.equals(left, right)
    if (op === '~=') return !this.equals(left, right)

    if (op === '<' || op === '<=' || op === '>' || op === '>=') {
      const comparable =
        (typeof left === 'number' && typeof right === 'number') ||
        (typeof left === 'string' && typeof right === 'string')
      if (!comparable) {
        throw new LuauError(
          `attempt to compare ${luaType(left)} with ${luaType(right)}`,
          line,
        )
      }
      if (op === '<') return left < right
      if (op === '<=') return left <= right
      if (op === '>') return left > right
      return left >= right
    }

    if (isLuaObject(left)) {
      const result = left.luaArith?.(op, right)
      if (result !== undefined) return result
    }
    if (isLuaObject(right) && (op === '+' || op === '*')) {
      const result = right.luaArith?.(op, left)
      if (result !== undefined) return result
    }

    const a = toNumber(left, line, 'perform arithmetic on')
    const b = toNumber(right, line, 'perform arithmetic on')
    switch (op) {
      case '+':
        return a + b
      case '-':
        return a - b
      case '*':
        return a * b
      case '/':
        return a / b
      case '//':
        return Math.floor(a / b)
      case '%':
        return a - Math.floor(a / b) * b
      case '^':
        return a ** b
      default:
        throw new LuauError(`Unsupported operator '${op}'`, line)
    }
  }

  private equals(left: LuaValue, right: LuaValue): boolean {
    if (left === right) return true
    if (isLuaObject(left)) {
      const result = left.luaEquals?.(right)
      if (result !== undefined) return result
    }
    return false
  }

  private async getIndex(object: LuaValue, key: LuaValue, line: number): Promise<LuaValue> {
    if (object === undefined) {
      throw new LuauError(`attempt to index nil with '${luaToString(key)}'`, line)
    }
    if (object instanceof LuaTable) return object.get(key)
    if (typeof object === 'string') {
      if (typeof key === 'string') {
        const lib = this.rootEnv.get('string')
        if (lib instanceof LuaTable) {
          const fn = lib.get(key)
          if (fn !== undefined) return fn
        }
      }
      throw new LuauError(`attempt to index a string value with '${luaToString(key)}'`, line)
    }
    if (isLuaObject(object)) {
      if (typeof key !== 'string' && typeof key !== 'number') return undefined
      return object.luaGet(String(key), this)
    }
    throw new LuauError(`attempt to index a ${luaType(object)} value`, line)
  }

  private async setIndex(
    object: LuaValue,
    key: LuaValue,
    value: LuaValue,
    line: number,
  ): Promise<void> {
    if (object === undefined) {
      throw new LuauError(`attempt to index nil with '${luaToString(key)}'`, line)
    }
    if (object instanceof LuaTable) {
      object.set(key, value)
      return
    }
    if (isLuaObject(object)) {
      if (!object.luaSet) {
        throw new LuauError(`attempt to assign to '${luaToString(key)}'`, line)
      }
      await object.luaSet(String(key), value, this)
      return
    }
    throw new LuauError(`attempt to index a ${luaType(object)} value`, line)
  }
}

// ---------- standard library ----------

const need = (args: LuaValue[], index: number): LuaValue => args[index]
const needString = (args: LuaValue[], index: number, line: number): string => {
  const value = args[index]
  if (typeof value !== 'string') {
    throw new LuauError(`string expected, got ${luaType(value)}`, line)
  }
  return value
}
const needTable = (args: LuaValue[], index: number, line: number): LuaTable => {
  const value = args[index]
  if (!(value instanceof LuaTable)) throw new LuauError(`table expected, got ${luaType(value)}`, line)
  return value
}

function makeTable(entries: Record<string, LuaValue>): LuaTable {
  const table = new LuaTable()
  for (const [key, value] of Object.entries(entries)) table.set(key, value)
  return table
}

/** Pure Luau globals: types, tables, strings, math and protected calls. */
export function createStandardLibrary(): Record<string, LuaValue> {
  const math = makeTable({
    pi: Math.PI,
    huge: Infinity,
    abs: native('math.abs', (args, _interp, line) => [Math.abs(toNumber(args[0], line, 'perform arithmetic on'))]),
    floor: native('math.floor', (args, _interp, line) => [Math.floor(toNumber(args[0], line, 'perform arithmetic on'))]),
    ceil: native('math.ceil', (args, _interp, line) => [Math.ceil(toNumber(args[0], line, 'perform arithmetic on'))]),
    round: native('math.round', (args, _interp, line) => [Math.round(toNumber(args[0], line, 'perform arithmetic on'))]),
    sqrt: native('math.sqrt', (args, _interp, line) => [Math.sqrt(toNumber(args[0], line, 'perform arithmetic on'))]),
    sin: native('math.sin', (args, _interp, line) => [Math.sin(toNumber(args[0], line, 'perform arithmetic on'))]),
    cos: native('math.cos', (args, _interp, line) => [Math.cos(toNumber(args[0], line, 'perform arithmetic on'))]),
    tan: native('math.tan', (args, _interp, line) => [Math.tan(toNumber(args[0], line, 'perform arithmetic on'))]),
    asin: native('math.asin', (args, _interp, line) => [Math.asin(toNumber(args[0], line, 'perform arithmetic on'))]),
    acos: native('math.acos', (args, _interp, line) => [Math.acos(toNumber(args[0], line, 'perform arithmetic on'))]),
    atan: native('math.atan', (args, _interp, line) => [Math.atan(toNumber(args[0], line, 'perform arithmetic on'))]),
    atan2: native('math.atan2', (args, _interp, line) => [
      Math.atan2(
        toNumber(args[0], line, 'perform arithmetic on'),
        toNumber(args[1], line, 'perform arithmetic on'),
      ),
    ]),
    rad: native('math.rad', (args, _interp, line) => [(toNumber(args[0], line, 'perform arithmetic on') * Math.PI) / 180]),
    deg: native('math.deg', (args, _interp, line) => [(toNumber(args[0], line, 'perform arithmetic on') * 180) / Math.PI]),
    min: native('math.min', (args, _interp, line) => [Math.min(...args.map((value) => toNumber(value, line, 'perform arithmetic on')))]),
    max: native('math.max', (args, _interp, line) => [Math.max(...args.map((value) => toNumber(value, line, 'perform arithmetic on')))]),
    clamp: native('math.clamp', (args, _interp, line) => [
      Math.min(
        toNumber(args[2], line, 'perform arithmetic on'),
        Math.max(
          toNumber(args[1], line, 'perform arithmetic on'),
          toNumber(args[0], line, 'perform arithmetic on'),
        ),
      ),
    ]),
    sign: native('math.sign', (args, _interp, line) => [Math.sign(toNumber(args[0], line, 'perform arithmetic on'))]),
    fmod: native('math.fmod', (args, _interp, line) => [
      toNumber(args[0], line, 'perform arithmetic on') % toNumber(args[1], line, 'perform arithmetic on'),
    ]),
    random: native('math.random', (args, _interp, line) => {
      if (args.length === 0) return [Math.random()]
      const low = args.length >= 2 ? toNumber(args[0], line, 'perform arithmetic on') : 1
      const high = toNumber(args.length >= 2 ? args[1] : args[0], line, 'perform arithmetic on')
      return [Math.floor(Math.random() * (high - low + 1)) + low]
    }),
    randomseed: native('math.randomseed', () => []),
  })

  const table = makeTable({
    insert: native('table.insert', (args, _interp, line) => {
      const target = needTable(args, 0, line)
      if (args.length >= 3) {
        const position = toNumber(args[1], line, 'perform arithmetic on')
        const length = target.length()
        const at = Math.min(Math.max(position, 1), length + 1)
        for (let index = length; index >= at; index -= 1) target.set(index + 1, target.get(index))
        target.set(at, args[2])
      } else {
        target.set(target.length() + 1, args[1])
      }
      return []
    }),
    remove: native('table.remove', (args, _interp, line) => {
      const target = needTable(args, 0, line)
      const length = target.length()
      if (length === 0) return [undefined]
      const at = args[1] === undefined ? length : toNumber(args[1], line, 'perform arithmetic on')
      if (at < 1 || at > length) return [undefined]
      const removed = target.get(at)
      for (let index = at; index < length; index += 1) target.set(index, target.get(index + 1))
      target.set(length, undefined)
      return [removed]
    }),
    concat: native('table.concat', (args, _interp, line) => {
      const target = needTable(args, 0, line)
      const separator = args[1] === undefined ? '' : luaToString(args[1])
      const first = args[2] === undefined ? 1 : toNumber(args[2], line, 'perform arithmetic on')
      const last = args[3] === undefined ? target.length() : toNumber(args[3], line, 'perform arithmetic on')
      const parts: string[] = []
      for (let index = first; index <= last; index += 1) parts.push(luaToString(target.get(index)))
      return [parts.join(separator)]
    }),
    find: native('table.find', (args, _interp, line) => {
      const target = needTable(args, 0, line)
      for (let index = 1; index <= target.length(); index += 1) {
        if (target.get(index) === args[1]) return [index]
      }
      return [undefined]
    }),
    unpack: native('table.unpack', (args, _interp, line) => {
      const target = needTable(args, 0, line)
      const first = args[1] === undefined ? 1 : toNumber(args[1], line, 'perform arithmetic on')
      const last = args[2] === undefined ? target.length() : toNumber(args[2], line, 'perform arithmetic on')
      const values: LuaValue[] = []
      for (let index = first; index <= last; index += 1) values.push(target.get(index))
      return values
    }),
  })

  const string = makeTable({
    len: native('string.len', (args, _interp, line) => [needString(args, 0, line).length]),
    upper: native('string.upper', (args, _interp, line) => [needString(args, 0, line).toUpperCase()]),
    lower: native('string.lower', (args, _interp, line) => [needString(args, 0, line).toLowerCase()]),
    reverse: native('string.reverse', (args, _interp, line) => [
      [...needString(args, 0, line)].reverse().join(''),
    ]),
    rep: native('string.rep', (args, _interp, line) => {
      const text = needString(args, 0, line)
      const count = Math.max(0, Math.floor(toNumber(args[1], line, 'perform arithmetic on')))
      return [text.repeat(Math.min(count, 10_000))]
    }),
    sub: native('string.sub', (args, _interp, line) => {
      const text = needString(args, 0, line)
      const start = toNumber(args[1], line, 'perform arithmetic on')
      const finish = args[2] === undefined ? -1 : toNumber(args[2], line, 'perform arithmetic on')
      const from = start < 0 ? text.length + start + 1 : start
      const to = finish < 0 ? text.length + finish + 1 : finish
      return [text.slice(Math.max(0, from - 1), Math.max(0, to))]
    }),
    find: native('string.find', (args, _interp, line) => {
      const text = needString(args, 0, line)
      const pattern = needString(args, 1, line)
      const start = args[2] === undefined ? 1 : toNumber(args[2], line, 'perform arithmetic on')
      const at = text.indexOf(pattern, Math.max(0, start - 1))
      return at < 0 ? [undefined] : [at + 1, at + pattern.length]
    }),
    format: native('string.format', (args, _interp, line) => {
      const template = needString(args, 0, line)
      let next = 1
      const text = template.replace(/%([-+0 #]*)(\d*)(?:\.(\d+))?([sdifgqxX%])/g, (_all, flags, width, precision, kind) => {
        if (kind === '%') return '%'
        const value = args[next]
        next += 1
        let rendered: string
        if (kind === 's') rendered = luaToString(value)
        else if (kind === 'q') rendered = JSON.stringify(luaToString(value))
        else if (kind === 'd' || kind === 'i') rendered = String(Math.trunc(toNumber(value, line, 'perform arithmetic on')))
        else if (kind === 'x' || kind === 'X') {
          const number = Math.trunc(toNumber(value, line, 'perform arithmetic on')) >>> 0
          rendered = kind === 'x' ? number.toString(16) : number.toString(16).toUpperCase()
        } else {
          const number = toNumber(value, line, 'perform arithmetic on')
          const digits = precision === '' || precision === undefined ? 6 : Math.max(0, Number(precision))
          if (kind === 'f') rendered = number.toFixed(digits)
          else rendered = String(Number(number.toPrecision(digits || 6)))
        }
        const target = width === '' ? 0 : Number(width)
        if (target > rendered.length) {
          const pad = flags.includes('0') && !flags.includes('-') ? '0' : ' '
          rendered = flags.includes('-')
            ? rendered.padEnd(target)
            : pad === '0' && /^[-+]?/.test(rendered)
              ? rendered.replace(/^([-+]?)(.*)$/, (_m, sign: string, rest: string) => sign + rest.padStart(target - sign.length, '0'))
              : rendered.padStart(target, pad)
        }
        return rendered
      })
      return [text]
    }),
  })

  const os = makeTable({
    clock: native('os.clock', () => [performance.now() / 1000]),
    time: native('os.time', () => [Math.floor(Date.now() / 1000)]),
  })

  const next = native('next', (args, _interp, line) => {
    const target = needTable(args, 0, line)
    const entry = target.next(args[1])
    return entry ? [entry[0], entry[1]] : []
  })

  const pairs = native('pairs', (args, _interp, line) => {
    const target = needTable(args, 0, line)
    return [next, target, undefined]
  })

  const ipairsIterator = native('ipairs iterator', (args, _interp, line) => {
    const target = needTable(args, 0, line)
    const index = toNumber(args[1], line, 'perform arithmetic on') + 1
    const value = target.get(index)
    return value === undefined ? [] : [index, value]
  })

  const ipairs = native('ipairs', (args, _interp, line) => {
    const target = needTable(args, 0, line)
    return [ipairsIterator, target, 0]
  })

  return {
    math,
    table,
    string,
    os,
    next,
    pairs,
    ipairs,
    type: native('type', (args) => [luaType(need(args, 0))]),
    typeof: native('typeof', (args) => {
      const value = need(args, 0)
      if (value === undefined) return ['nil']
      if (isLuaObject(value)) return [value.luaType?.() ?? 'userdata']
      return [luaType(value)]
    }),
    tostring: native('tostring', (args) => [luaToString(need(args, 0))]),
    tonumber: native('tonumber', (args, _interp, line) => {
      const value = need(args, 0)
      if (typeof value === 'number') return [value]
      if (typeof value === 'string') {
        const base = args[1] === undefined ? 10 : toNumber(args[1], line, 'perform arithmetic on')
        const parsed = base === 10 ? Number(value.trim()) : parseInt(value.trim(), base)
        return [value.trim() !== '' && Number.isFinite(parsed) ? parsed : undefined]
      }
      return [undefined]
    }),
    error: native('error', (args, _interp, line) => {
      const message = args[0] === undefined ? 'nil' : luaToString(args[0])
      throw new LuauError(message, line)
    }),
    assert: native('assert', (args) => {
      if (!truthy(args[0])) {
        throw new LuauError(args[1] === undefined ? 'assertion failed!' : luaToString(args[1]))
      }
      return args
    }),
    pcall: native('pcall', async (args, interp, line) => {
      const fn = args[0]
      try {
        const values = await interp.call(fn, args.slice(1), line)
        return [true, ...values]
      } catch (error) {
        if (error instanceof StopScript) throw error
        return [false, error instanceof Error ? error.message : luaToString(error as LuaValue)]
      }
    }),
    select: native('select', (args, _interp, line) => {
      if (args[0] === '#') return [args.length - 1]
      const index = toNumber(args[0], line, 'perform arithmetic on')
      const rest = args.slice(1)
      if (index < 0) return rest.slice(Math.max(0, rest.length + index))
      return rest.slice(Math.max(0, index - 1))
    }),
    unpack: native('unpack', (args, _interp, line) => {
      const target = needTable(args, 0, line)
      return target.array()
    }),
  }
}
