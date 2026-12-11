import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { resolveOpenCodeConfigDirectory } from '../../../shared/agent-launch/plugins/opencode/opencode-config-directory'
import { readNodeFileWithinLimit } from '../../../shared/file-content/node-bounded-file-reader'
import type { InitializeResponse } from '../generated/acp-protocol.generated'

const COMMAND_FILE_MAX_BYTES = 256 * 1024

/** OpenCode 2.x runs a `/command` unseen: it ends the prompt at once and streams none of the reply.
 *  Sending the command file's own text instead makes it an ordinary prompt, answered in the chat.
 *  Commands without a file, such as a plugin's, stay OpenCode's to run. */
export async function openCodeCommandPrompt(
  text: string,
  initialized: InitializeResponse,
  cwd: string
): Promise<string> {
  // 1.x waits for its commands.
  if (Number.parseInt(initialized.agentInfo?.version ?? '', 10) < 2) {
    return text
  }
  const [, name, args] = /^\s*\/(\S+)\s*([^]*)$/.exec(text) ?? []
  if (!name || name.includes('\\') || name.split('/').some((part) => !part || part === '..')) {
    return text
  }
  const file = await readCommandFile(name, cwd)
  const [, frontmatter, body] =
    /^(?:---[ \t]*\r?\n([^]*?)\r?\n---[ \t]*(?:\r?\n|$))?([^]*)$/.exec(file ?? '') ?? []
  // Only OpenCode can apply these; dropping them could run a read-only command with write access.
  if (!body?.trim() || /^(?:agent|model|subagent|subtask)\s*:/m.test(frontmatter ?? '')) {
    return text
  }
  return `The user ran the command /${name}${args ? ' with these arguments' : ' without arguments'}. Follow its instructions below, filling any argument placeholders such as $ARGUMENTS.${args ? `\n\n<arguments>\n${args}\n</arguments>` : ''}\n\n${body.trim()}`
}

async function readCommandFile(name: string, cwd: string): Promise<string | null> {
  const folders: string[] = []
  for (let folder = cwd; ; folder = dirname(folder)) {
    folders.push(join(folder, '.opencode'))
    if (dirname(folder) === folder) {
      break
    }
  }
  folders.push(
    process.env.OPENCODE_CONFIG_DIR?.trim() || resolveOpenCodeConfigDirectory(),
    join(homedir(), '.opencode')
  )
  for (const folder of folders) {
    // OpenCode reads both folders, and `commands` wins.
    for (const kind of ['commands', 'command']) {
      const read = await readNodeFileWithinLimit(
        join(folder, kind, `${name}.md`),
        COMMAND_FILE_MAX_BYTES,
        { regularFileOnly: true }
      ).catch(() => null)
      if (read) {
        return read.buffer.toString('utf8').replace(/^﻿/, '')
      }
    }
  }
  return null
}
