import { execFileSync, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { resolve, sep } from 'node:path'
import { createError, defineEventHandler, getHeader, getRequestIP, readBody } from 'h3'
import { useRuntimeConfig } from '#imports'

type EditorId =
  | 'cursor'
  | 'windsurf'
  | 'code-insiders'
  | 'code'
  | 'zed'
  | 'webstorm'
  | 'subl'

interface EditorSpec {
  id: EditorId
  label: string
  cli: string[]
  macApp: string
  macBin: string
  winProcesses: string[]
  winPaths: string[]
  linuxWmClass: string
  protocol?: string
  getArgs: (file: string, line: number, col: number) => string[]
}

interface OpenBody {
  file?: string
  line?: number
  column?: number
  editor?: string
}

const LOCAL_APP = process.env.LOCALAPPDATA || ''
const PROG_FILES = process.env.ProgramFiles || 'C:\\Program Files'
const PROG_FILES_X86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)'
const HOME = homedir()

const EDITORS: EditorSpec[] = [
  {
    id: 'cursor',
    label: 'Cursor',
    cli: ['cursor'],
    macApp: 'Cursor',
    macBin: 'Contents/Resources/app/bin/cursor',
    winProcesses: ['Cursor'],
    winPaths: [
      `${LOCAL_APP}\\Programs\\cursor\\Cursor.exe`,
      `${LOCAL_APP}\\Programs\\cursor\\resources\\app\\bin\\cursor.cmd`,
    ],
    linuxWmClass: 'cursor',
    protocol: 'cursor',
    getArgs: (file, line, col) => ['-r', '-g', `${file}:${line}:${col}`],
  },
  {
    id: 'windsurf',
    label: 'Windsurf',
    cli: ['windsurf'],
    macApp: 'Windsurf',
    macBin: 'Contents/Resources/app/bin/windsurf',
    winProcesses: ['Windsurf'],
    winPaths: [
      `${LOCAL_APP}\\Programs\\Windsurf\\Windsurf.exe`,
      `${LOCAL_APP}\\Programs\\Windsurf\\bin\\windsurf.cmd`,
    ],
    linuxWmClass: 'windsurf',
    protocol: 'windsurf',
    getArgs: (file, line, col) => ['-r', '-g', `${file}:${line}:${col}`],
  },
  {
    id: 'code-insiders',
    label: 'VS Code Insiders',
    cli: ['code-insiders'],
    macApp: 'Visual Studio Code - Insiders',
    macBin: 'Contents/Resources/app/bin/code-insiders',
    winProcesses: ['Code - Insiders'],
    winPaths: [
      `${LOCAL_APP}\\Programs\\Microsoft VS Code Insiders\\Code - Insiders.exe`,
      `${PROG_FILES}\\Microsoft VS Code Insiders\\Code - Insiders.exe`,
    ],
    linuxWmClass: 'code-insiders',
    protocol: 'vscode-insiders',
    getArgs: (file, line, col) => ['-r', '-g', `${file}:${line}:${col}`],
  },
  {
    id: 'code',
    label: 'VS Code',
    cli: ['code'],
    macApp: 'Visual Studio Code',
    macBin: 'Contents/Resources/app/bin/code',
    winProcesses: ['Code'],
    winPaths: [
      `${LOCAL_APP}\\Programs\\Microsoft VS Code\\Code.exe`,
      `${PROG_FILES}\\Microsoft VS Code\\Code.exe`,
      `${PROG_FILES_X86}\\Microsoft VS Code\\Code.exe`,
    ],
    linuxWmClass: 'code',
    protocol: 'vscode',
    getArgs: (file, line, col) => ['-r', '-g', `${file}:${line}:${col}`],
  },
  {
    id: 'zed',
    label: 'Zed',
    cli: ['zed'],
    macApp: 'Zed',
    macBin: 'Contents/MacOS/cli',
    winProcesses: ['zed'],
    winPaths: [`${LOCAL_APP}\\Programs\\Zed\\zed.exe`],
    linuxWmClass: 'dev.zed.Zed',
    protocol: 'zed',
    getArgs: (file, line, col) => [`${file}:${line}:${col}`],
  },
  {
    id: 'webstorm',
    label: 'WebStorm',
    cli: ['webstorm', 'webstorm64'],
    macApp: 'WebStorm',
    macBin: 'Contents/MacOS/webstorm',
    winProcesses: ['webstorm64'],
    winPaths: [],
    linuxWmClass: 'jetbrains-webstorm',
    getArgs: (file, line, col) => ['--line', String(line), '--column', String(col), file],
  },
  {
    id: 'subl',
    label: 'Sublime Text',
    cli: ['subl'],
    macApp: 'Sublime Text',
    macBin: 'Contents/SharedSupport/bin/subl',
    winProcesses: ['sublime_text'],
    winPaths: [`${PROG_FILES}\\Sublime Text\\subl.exe`],
    linuxWmClass: 'sublime_text',
    getArgs: (file, line, col) => [`${file}:${line}:${col}`],
  },
]

const EDITOR_MAP = new Map<string, EditorSpec>(EDITORS.map((e) => [e.id, e]))

function findOnPath(cmd: string): string | null {
  try {
    const tool = process.platform === 'win32' ? 'where.exe' : 'which'
    const out = execFileSync(tool, [cmd], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      windowsHide: true,
      timeout: 1500,
    })
    const candidates = out
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)

    if (process.platform === 'win32') {
      return (
        candidates.find((c) => /\.(exe|cmd|bat)$/i.test(c) && existsSync(c)) ||
        candidates.find((c) => existsSync(c)) ||
        null
      )
    }
    return candidates[0] || null
  } catch {
    return null
  }
}

function findEditorBinary(spec: EditorSpec): string | null {
  if (process.platform === 'win32') {
    for (const p of spec.winPaths) {
      if (p && existsSync(p)) return p
    }
    for (const cmd of spec.cli) {
      const found = findOnPath(cmd)
      if (found) return found
    }
    return null
  }

  if (process.platform === 'darwin') {
    const appBins = [
      `/Applications/${spec.macApp}.app/${spec.macBin}`,
      `${HOME}/Applications/${spec.macApp}.app/${spec.macBin}`,
    ]
    for (const p of appBins) {
      if (existsSync(p)) return p
    }
    for (const cmd of spec.cli) {
      const found = findOnPath(cmd)
      if (found) return found
    }
    return null
  }

  for (const cmd of spec.cli) {
    const found = findOnPath(cmd)
    if (found) return found
    for (const dir of ['/usr/bin', '/usr/local/bin', '/snap/bin', `${HOME}/.local/bin`]) {
      const candidate = `${dir}/${cmd}`
      if (existsSync(candidate)) return candidate
    }
  }
  return null
}

function detectRunningEditor(): EditorSpec | null {
  const envEditor = (
    process.env.LAUNCH_EDITOR ||
    process.env.VISUAL ||
    process.env.EDITOR ||
    ''
  )
    .trim()
    .toLowerCase()
  if (envEditor) {
    const byEnv = EDITORS.find((e) => e.id === envEditor || e.cli.includes(envEditor))
    if (byEnv) return byEnv
  }

  try {
    if (process.platform === 'win32') {
      const out = execFileSync('tasklist', ['/FO', 'CSV', '/NH'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        windowsHide: true,
        timeout: 1500,
      }).toLowerCase()

      for (const spec of EDITORS) {
        if (spec.winProcesses.some((p) => out.includes(`"${p.toLowerCase()}.exe"`))) {
          return spec
        }
      }
    } else if (process.platform === 'darwin') {
      const out = execFileSync('ps', ['-axo', 'comm'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout: 1500,
      })

      for (const spec of EDITORS) {
        if (out.includes(`/${spec.macApp}.app/`)) {
          return spec
        }
      }
    } else {
      const out = execFileSync('ps', ['-eo', 'comm'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout: 1500,
      }).toLowerCase()

      for (const spec of EDITORS) {
        if (spec.cli.some((c) => new RegExp(`^${c}$`, 'm').test(out))) {
          return spec
        }
      }
    }
  } catch {
    // Ignore process inspection failure and fall through to installed check
  }

  for (const spec of EDITORS) {
    if (findEditorBinary(spec)) return spec
  }

  return null
}

function focusEditorWindow(spec: EditorSpec) {
  if (process.platform === 'darwin') {
    spawn('open', ['-a', spec.macApp], { detached: true, stdio: 'ignore' }).unref()
    return
  }

  if (process.platform === 'win32') {
    const names = spec.winProcesses.map((n) => `'${n}'`).join(',')
    const psScript = [
      `$names = @(${names})`,
      `$p = $null`,
      `for ($i = 0; $i -lt 12; $i++) {`,
      `  $p = Get-Process -Name $names -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1`,
      `  if ($p) { break }`,
      `  Start-Sleep -Milliseconds 150`,
      `}`,
      `if ($p) {`,
      `  $sig = '[DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr h, int n); [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h); [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);'`,
      `  $w = Add-Type -MemberDefinition $sig -Name 'DtWinFocus' -Namespace 'Win32' -PassThru`,
      `  if ($w::IsIconic($p.MainWindowHandle)) { $w::ShowWindowAsync($p.MainWindowHandle, 9) | Out-Null }`,
      `  (New-Object -ComObject WScript.Shell).AppActivate($p.Id) | Out-Null`,
      `  $w::SetForegroundWindow($p.MainWindowHandle) | Out-Null`,
      `}`,
    ].join('; ')

    spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', psScript],
      { detached: true, stdio: 'ignore', windowsHide: true },
    ).unref()
    return
  }

  if (findOnPath('wmctrl')) {
    spawn('wmctrl', ['-xa', spec.linuxWmClass], { detached: true, stdio: 'ignore' }).unref()
  } else if (findOnPath('xdotool')) {
    spawn('xdotool', ['search', '--onlyvisible', '--class', spec.linuxWmClass, 'windowactivate'], {
      detached: true,
      stdio: 'ignore',
    }).unref()
  }
}

function launchBinary(bin: string, args: string[]) {
  if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(bin)) {
    const cmdLine = `""${bin}" ${args.map((a) => `"${a}"`).join(' ')}"`
    spawn('cmd.exe', ['/d', '/s', '/c', cmdLine], {
      windowsVerbatimArguments: true,
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    }).unref()
    return
  }

  spawn(bin, args, {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  }).unref()
}

function launchViaProtocol(spec: EditorSpec, fullPath: string, line: number, col: number): boolean {
  if (!spec.protocol) return false

  const encodedPath = fullPath
    .replace(/\\/g, '/')
    .split('/')
    .map((seg, idx) => (idx === 0 && /^[A-Za-z]:$/.test(seg) ? seg : encodeURIComponent(seg)))
    .join('/')
    .replace(/^\/+/, '')

  const uri = `${spec.protocol}://file/${encodedPath}:${line}:${col}`

  if (process.platform === 'win32') {
    spawn('explorer.exe', [uri], { detached: true, stdio: 'ignore' }).unref()
  } else if (process.platform === 'darwin') {
    spawn('open', [uri], { detached: true, stdio: 'ignore' }).unref()
  } else {
    spawn('xdg-open', [uri], { detached: true, stdio: 'ignore' }).unref()
  }
  return true
}

export default defineEventHandler(async (event) => {
  if (!import.meta.dev) {
    throw createError({ statusCode: 404, message: 'Not Found' })
  }

  const ip =
    getRequestIP(event, { xForwardedFor: false }) ||
    event.node?.req?.socket?.remoteAddress ||
    ''
  const isLoopbackIp =
    !ip || ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1'

  const host = (getHeader(event, 'host') || '').toLowerCase()
  const isLocalHost =
    host.startsWith('localhost') ||
    host.startsWith('127.0.0.1') ||
    host.startsWith('[::1]')

  if (!isLoopbackIp || !isLocalHost) {
    throw createError({ statusCode: 403, message: 'Local development only' })
  }

  const body = await readBody<OpenBody>(event).catch((): OpenBody => ({}))
  const rawFile = String(body?.file ?? '').trim()

  if (!rawFile) {
    throw createError({ statusCode: 400, message: 'Missing file path' })
  }

  const config = useRuntimeConfig(event)
  const rootDir = resolve(String(config.psptDevtoolsRootDir || process.cwd()))
  const fullPath = resolve(rootDir, rawFile)

  const isInsideRoot =
    process.platform === 'win32'
      ? fullPath.toLowerCase() === rootDir.toLowerCase() ||
        fullPath.toLowerCase().startsWith((rootDir + sep).toLowerCase())
      : fullPath === rootDir || fullPath.startsWith(rootDir + sep)

  if (!isInsideRoot) {
    throw createError({ statusCode: 403, message: 'Path is outside the project root' })
  }

  if (/[;&|`$<>"^%!\r\n]/.test(fullPath)) {
    throw createError({ statusCode: 400, message: 'Invalid characters in file path' })
  }

  const line = Math.max(1, Number(body?.line) || 1)
  const col = Math.max(1, Number(body?.column) || 1)

  const requested = String(body?.editor ?? 'auto').trim().toLowerCase()
  const spec =
    requested !== 'auto' && EDITOR_MAP.has(requested)
      ? EDITOR_MAP.get(requested)!
      : detectRunningEditor() || EDITOR_MAP.get('code')!

  const bin = findEditorBinary(spec)
  if (bin) {
    launchBinary(bin, spec.getArgs(fullPath, line, col))
    focusEditorWindow(spec)
    return { ok: true, editor: spec.id, editorLabel: spec.label, opened: `${fullPath}:${line}:${col}` }
  }

  if (launchViaProtocol(spec, fullPath, line, col)) {
    return { ok: true, editor: spec.id, editorLabel: spec.label, opened: `${fullPath}:${line}:${col}` }
  }

  throw createError({
    statusCode: 500,
    message: `Could not find ${spec.label} on this machine.`,
  })
})
