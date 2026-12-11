import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, expect, it } from 'vitest'
import { acpLaunchSpecFor } from '../launch/acp-launch-registry'
import { acpDispatchPrompt } from '../turns/acp-prompt-content'

const root = mkdtempSync(join(tmpdir(), 'opencode-command-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))
const cwd = join(root, 'packages', 'app')
const commands = join(root, '.opencode', 'commands')
mkdirSync(cwd, { recursive: true })
mkdirSync(commands, { recursive: true })
writeFileSync(
  join(commands, 'zz-ship.md'),
  '---\r\ndescription: x\r\n---\r\nShip it: $ARGUMENTS\r\n'
)
writeFileSync(join(commands, 'zz-pinned.md'), '---\nagent: plan\n---\nLook around.\n')
writeFileSync(join(root, '.opencode', 'secret.md'), 'secret')

async function sent(text: string, version = '2.5.1', agent = 'opencode2') {
  const blocks = await acpDispatchPrompt(
    { kind: 'message', role: 'user', blocks: [{ type: 'text', text }] },
    {
      spec: acpLaunchSpecFor(agent)!,
      connection: {
        initialize: async () => ({ protocolVersion: 1, agentInfo: { name: 'OpenCode', version } })
      },
      cwd
    }
  )
  return Array.isArray(blocks) && blocks[0]?.type === 'text' ? blocks[0].text : null
}

it('never hands OpenCode 2 a command file it would run unseen', async () => {
  const text = await sent('/zz-ship only staged\nfiles')
  expect(text).toMatch(/^[^/]/)
  expect(text).toContain('<arguments>\nonly staged\nfiles\n</arguments>')
  expect(text).toMatch(/\n\nShip it: \$ARGUMENTS$/)
})

it.each(['/zz-pinned', '/zz-plugin on', '/../secret', '/home/me/x is broken', 'run /zz-ship'])(
  'leaves %s as written',
  async (text) => expect(await sent(text)).toBe(text)
)

it('leaves OpenCode 1 and Kilo commands as written', async () => {
  expect(await sent('/zz-ship', '7.8.40', 'kilo')).toBe('/zz-ship')
  expect(await sent('/zz-ship', '1.19.6')).toBe('/zz-ship')
})
