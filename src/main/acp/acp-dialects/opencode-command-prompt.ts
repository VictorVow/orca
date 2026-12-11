import type { AvailableCommand, InitializeResponse } from '../generated/acp-protocol.generated'

// These act on the session itself, which a model reading their name cannot do.
const SESSION_COMMANDS = new Set(['compact', 'goal', 'automation'])

/** OpenCode 2.x runs a `/command` unseen: it ends the prompt at once and streams none of the reply.
 *  Leading with other words makes it an ordinary prompt, which the model answers in the chat. */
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
  if (!name || SESSION_COMMANDS.has(name) || !isOpenCodeCommand(name, reported)) {
    return text
  }
  return `The user invoked /${name}, as written below. If an available skill has that exact name, load it with the skill tool and follow it. Otherwise follow the OpenCode command of that name, from its file in a project or global OpenCode commands folder. If there is neither, say so.\n\n${text}`
}

function isOpenCodeCommand(
  name: string,
  reported: readonly AvailableCommand[] | undefined
): boolean {
  if (!reported) {
    // A chat's first prompt can beat the report; a path is not a command.
    return !name.includes('/')
  }
  // OpenCode lists commands, then `compact`, then skills no command shadows, which it answers in the chat.
  const end = reported.findIndex((command) => command.name === 'compact')
  return reported.slice(0, Math.max(end, 0)).some((command) => command.name === name)
}
