import { expect, it } from 'vitest'
import { acpLaunchSpecFor } from '../launch/acp-launch-registry'
import { acpDispatchPrompt } from '../turns/acp-prompt-content'

async function sent(
  text: string,
  version = '2.5.1',
  commands: string[] | null = ['git-commit', 'compact', 'ponytail']
) {
  const blocks = await acpDispatchPrompt(
    { kind: 'message', role: 'user', blocks: [{ type: 'text', text }] },
    {
      spec: acpLaunchSpecFor('opencode2')!,
      connection: {
        initialize: async () => ({ protocolVersion: 1, agentInfo: { name: 'OpenCode', version } })
      },
      options: {
        readReportedCommands: () => commands?.map((name) => ({ name, description: `${name} help` }))
      },
      cwd: '/'
    }
  )
  return Array.isArray(blocks) && blocks[0]?.type === 'text' ? blocks[0].text : null
}

it('never hands OpenCode 2 a command it would run unseen', async () => {
  const text = await sent('/git-commit only staged')
  expect(text).toMatch(/^The user invoked \/git-commit,/)
  expect(text).toMatch(/\n\n\/git-commit only staged$/)
})

it.each(['/ponytail hi', '/compact', '/home/me/x is broken', 'run /git-commit'])(
  'leaves %s as written',
  async (text) => expect(await sent(text)).toBe(text)
)

it('leaves OpenCode 1 commands as written', async () => {
  expect(await sent('/git-commit', '1.19.6')).toBe('/git-commit')
})

it('treats a name sent before the command list arrives as a command, but not a path', async () => {
  expect(await sent('/git-commit', '2.5.1', null)).not.toMatch(/^\//)
  expect(await sent('/home/me/x', '2.5.1', null)).toBe('/home/me/x')
})
