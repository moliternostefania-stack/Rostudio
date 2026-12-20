import { expect, test } from '@playwright/test'
import {
  createStandardLibrary,
  LuaTable,
  LuauInterpreter,
  luaToString,
  native,
  StopScript,
  type LuaValue,
} from '../src/runtime/luau'

function makeInterpreter(extra: Record<string, LuaValue> = {}, maxSteps?: number) {
  const output: string[] = []
  const globals: Record<string, LuaValue> = {
    ...createStandardLibrary(),
    print: native('print', (args) => {
      output.push(args.map((value) => luaToString(value)).join('\t'))
      return []
    }),
    ...extra,
  }
  return { output, interp: new LuauInterpreter(globals, { maxSteps }) }
}

test('Luau runs loops, functions, tables and string methods', async () => {
  const { output, interp } = makeInterpreter()
  await interp.run(`
    local total = 0
    for i = 1, 5 do
      total = total + i
    end
    local function greet(name)
      return "Hi " .. name
    end
    print(greet("Ada"), total)
    local list = {10, 20, 30}
    table.insert(list, 40)
    print(#list, list[4], table.concat(list, ","))
    local text = "Roblox"
    print(text:upper(), string.sub(text, 2, 3))
    local n = 0
    repeat
      n = n + 1
    until n == 3
    while n > 0 do
      n = n - 1
    end
    print(n)
  `)
  expect(output).toEqual([
    'Hi Ada\t15',
    '4\t40\t10,20,30,40',
    'ROBLOX\tob',
    '0',
  ])
})

test('Luau pairs, ipairs, pcall and errors keep scripts readable', async () => {
  const { output, interp } = makeInterpreter()
  await interp.run(`
    local sum = 0
    for _, value in ipairs({2, 4, 6}) do
      sum = sum + value
    end
    print(sum)
    local keys = {}
    for key, value in pairs({a = 1, b = 2}) do
      table.insert(keys, key .. "=" .. value)
    end
    print(table.concat(keys, ","))
    local ok, message = pcall(function()
      error("boom")
    end)
    print(ok, message)
    print(pcall(function()
      return 7
    end))
  `)
  expect(output).toEqual(['12', 'a=1,b=2', 'false\tboom', 'true\t7'])
  await expect(interp.run('error("kaboom")')).rejects.toThrow('kaboom')
  // Runtime errors keep the source line, so Output can show ScriptName:line.
  await expect(interp.run('\n\nerror("kaboom")')).rejects.toMatchObject({ line: 3 })
})

test('a tight loop and a syntax error both stop with a clear message', async () => {
  const { interp } = makeInterpreter({}, 500)
  await expect(interp.run('while true do end')).rejects.toThrow(
    'Script ran too long without waiting',
  )
  await expect(interp.run('print("missing')).rejects.toThrow('Unfinished string')
  await expect(interp.run('local x = ')).rejects.toThrow('Unexpected symbol')
})

test('task.wait resets the step budget and a stop ends the script quietly', async () => {
  let stopped = false
  const task = new LuaTable().with({
    wait: native('wait', async (_args, interp) => {
      await new Promise((resolve) => setTimeout(resolve, 0))
      interp.resetBudget()
      return [0]
    }),
  })
  const { output, interp } = makeInterpreter({ task }, 300)
  await interp.run(`
    local n = 0
    while n < 50 do
      n = n + 1
      task.wait(0)
    end
    print(n)
  `)
  expect(output).toEqual(['50'])

  const stopping = new LuauInterpreter(
    {
      ...createStandardLibrary(),
      task,
    },
    { checkStop: () => stopped },
  )
  setTimeout(() => {
    stopped = true
  }, 0)
  await expect(stopping.run('while true do task.wait(0) end')).rejects.toBeInstanceOf(StopScript)
})
