import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, expect, it } from 'vitest'
import { pickedSkillsInText } from '../../../shared/agent-session/requests/structured-agent-session-send-mutation'
import type { AgentJournalMessageItem } from '../../../shared/agent-session/journal/agent-session-journal-types'
import { acpPromptBlocks } from './acp-prompt-content'

const root = mkdtempSync(join(tmpdir(), 'acp-skill-content-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

function skillFile(name: string, body: string): string {
  const path = join(root, `${name}-SKILL.md`)
  writeFileSync(path, `---\nname: ${name}\ndescription: test\n---\n${body}`)
  return path
}

// A skill pick must reach the model as its instructions, not as a bare `/name` the agent's
// command catalog swallows without a turn (OpenCode routes it where no ACP client observes output).
it('inlines picked skill content ahead of the message text', async () => {
  const path = skillFile('ponytail', 'Answer tersely.')
  const body: AgentJournalMessageItem = {
    kind: 'message',
    role: 'user',
    blocks: [{ type: 'text', text: '/ponytail what do you think?' }],
    skills: [{ name: 'ponytail', path }]
  }
  const blocks = await acpPromptBlocks(body, false)
  const first = blocks[0]
  if (first?.type !== 'text') {
    throw new Error('expected the skill content as the leading text block')
  }
  expect(first.text).toContain('<skill_content name="ponytail">')
  expect(first.text).toContain('Answer tersely.')
  expect(first.text).toContain(`Base directory for this skill: ${root}`)
  expect(blocks[1]).toEqual({ type: 'text', text: '/ponytail what do you think?' })
})

it('sends the bare mention when the skill file cannot be read', async () => {
  const body: AgentJournalMessageItem = {
    kind: 'message',
    role: 'user',
    blocks: [{ type: 'text', text: '/gone' }],
    skills: [{ name: 'gone', path: join(root, 'missing-SKILL.md') }]
  }
  const blocks = await acpPromptBlocks(body, false)
  expect(blocks).toEqual([{ type: 'text', text: '/gone' }])
})

it('picks slash-sigil skills out of the message text', () => {
  const skills = [{ name: 'ponytail', path: '/x/SKILL.md' }]
  expect(pickedSkillsInText('/ponytail hi', skills).map((skill) => skill.name)).toEqual([
    'ponytail'
  ])
  expect(pickedSkillsInText('run /ponytail now', skills).map((skill) => skill.name)).toEqual([
    'ponytail'
  ])
  expect(pickedSkillsInText('not-a-skill-mention', skills)).toEqual([])
})
