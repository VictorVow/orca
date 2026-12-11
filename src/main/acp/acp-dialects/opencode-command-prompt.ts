import type { AvailableCommand, InitializeResponse } from '../generated/acp-protocol.generated'

// These act on the session itself, which a model reading their name cannot do.
const SESSION_COMMANDS = new Set(['compact', 'goal', 'automation'])

/** OpenCode 2.x runs a `/command` unseen: it ends the prompt at once and streams none of the reply.
 *  Leading with other words makes it an ordinary prompt, which the model answers in the chat. A command file's own
 *  agent, model and subagent settings are lost. */
export function openCodeCommandPrompt(
  text: string,
  initialized: InitializeResponse,
  reported: readonly AvailableCommand[] | undefined
): string {
  // 1.x waits for its commands.
  if (Number.parseInt(initialized.agentInfo?.version ?? '', 10) < 2) {
    return text
  }
  const name = /^\s*\/(\S+)/.exec(text)?.[1]
  if (!name || SESSION_COMMANDS.has(name)) {
    return text
  }
  // A chat's first prompt can beat the report; a path is not a command.
  const command = reported ? openCodeCommand(name, reported) : !name.includes('/') && { name }
  if (!command) {
    return text
  }
  const description =
    'description' in command && command.description
      ? ` It is described as: ${JSON.stringify(command.description)}.`
      : ''
  return `The user invoked /${name}, as written below.${description} If an available skill has that exact name, load it with the skill tool and follow it. Otherwise read the OpenCode command's own instructions, from \`commands/${name}.md\` or \`command/${name}.md\` in this project's hidden \`.opencode\` folder or the global \`~/.config/opencode\` folder, or from \`commands\` in an \`opencode.json\` or \`opencode.jsonc\` in the project or that global folder, and follow them. If there are none, do what its description says, or say that it was not found if it has none.\n\n${text}`
}

function openCodeCommand(
  name: string,
  reported: readonly AvailableCommand[]
): AvailableCommand | undefined {
  // OpenCode lists commands, then `compact`, then skills no command shadows, which it answers in the chat.
  const end = reported.findIndex((command) => command.name === 'compact')
  return reported.slice(0, end === -1 ? undefined : end).find((command) => command.name === name)
}
