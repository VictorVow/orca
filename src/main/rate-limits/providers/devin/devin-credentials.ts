import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { parse } from 'smol-toml'
import { z } from 'zod'
import { resolveAbsoluteDirOverride } from '../../../../shared/file-access/absolute-dir-override'
import { lazyZodSchema } from '../../../../shared/schema/lazy-zod-schema'
import { getManagedDataAccountService } from '../../../managed-data-accounts/service'

const DEFAULT_API_SERVER_URL = 'https://server.codeium.com'

const credentialsSchema = lazyZodSchema(() =>
  z.object({
    windsurf_api_key: z.string().trim().min(1),
    // The key is sent here, so never over plain HTTP.
    api_server_url: z.url({ protocol: /^https$/ }).optional()
  })
)

export type DevinCredentials = { apiKey: string; apiServerUrl: string }

export type DevinCredentialsRead =
  | { status: 'ok'; credentials: DevinCredentials; managed: boolean }
  | { status: 'missing' }
  | { status: 'error' }

export function parseDevinCredentials(toml: string): DevinCredentials | null {
  try {
    const parsed = credentialsSchema.safeParse(parse(toml))
    return parsed.success
      ? {
          apiKey: parsed.data.windsurf_api_key,
          apiServerUrl: (parsed.data.api_server_url ?? DEFAULT_API_SERVER_URL).replace(/\/+$/, '')
        }
      : null
  } catch {
    return null
  }
}

function devinDataHome(): { path: string; managed: boolean } {
  const accounts = getManagedDataAccountService()
  const selected = accounts.launchEnvironment('devin').XDG_DATA_HOME
  if (selected) {
    return { path: selected, managed: true }
  }
  // Orca started from a managed-account pane inherits that account's data home.
  const env = { ...process.env }
  accounts.restoreOriginalEnvironment(env)
  const path =
    process.platform === 'win32'
      ? resolveAbsoluteDirOverride(env.APPDATA, join(homedir(), 'AppData', 'Roaming'))
      : resolveAbsoluteDirOverride(env.XDG_DATA_HOME, join(homedir(), '.local', 'share'))
  return { path, managed: false }
}

/** Reads the login new Devin launches would use: the selected Orca account, else the CLI's own. */
export async function readDevinCredentials(): Promise<DevinCredentialsRead> {
  let toml: string
  let managed: boolean
  try {
    const dataHome = devinDataHome()
    managed = dataHome.managed
    toml = await readFile(join(dataHome.path, 'devin', 'credentials.toml'), 'utf8')
  } catch (error) {
    const missing = error instanceof Error && 'code' in error && error.code === 'ENOENT'
    return { status: missing ? 'missing' : 'error' }
  }
  const credentials = parseDevinCredentials(toml)
  return credentials ? { status: 'ok', credentials, managed } : { status: 'error' }
}
