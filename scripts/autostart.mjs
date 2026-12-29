import { execFileSync } from 'node:child_process'
import { chmodSync, copyFileSync, mkdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

export function job(home, node, target) {
  const dir = join(home, 'Library/Application Support/Tokmeter')
  return {
    Label: 'com.eddie318.tokmeter',
    ProgramArguments: ['/bin/sh', join(dir, 'start.sh'), resolve(target), node, join(dir, 'clocks.mjs')],
    RunAtLoad: true,
    StartInterval: 15,
    ProcessType: 'Background',
    StandardErrorPath: join(dir, 'error.log'),
  }
}

function main(action, target = 'dist') {
  if (process.platform !== 'darwin' || !process.getuid()) throw Error('Run as your macOS login user.')
  if (!['install', 'remove'].includes(action)) throw Error('Expected install [frontend directory] or remove.')
  const config = job(homedir(), process.execPath, target)
  const [, start, frontend, , clocks] = config.ProgramArguments
  const agents = join(homedir(), 'Library/LaunchAgents')
  const plist = join(agents, config.Label + '.plist')
  const domain = 'gui/' + process.getuid()
  const service = domain + '/' + config.Label
  const ctl = (...args) => execFileSync('/bin/launchctl', args, { stdio: 'pipe' })
  function stop() {
    try { ctl('print', service) }
    catch (error) { if (error.status === 113) return; throw error }
    ctl('bootout', service)
  }

  if (action === 'remove') {
    stop()
    for (const file of [plist, start, clocks, config.StandardErrorPath]) rmSync(file, { force: true })
    console.log('Removed automatic collection. Saved timing samples are unchanged.')
    return
  }
  if (!statSync(join(frontend, 'index.html')).isFile()) throw Error('Select a built Tokmeter directory.')
  const xml = execFileSync('/usr/bin/plutil', ['-convert', 'xml1', '-o', '-', '-'], {
    input: JSON.stringify(config),
  })
  mkdirSync(agents, { recursive: true })
  mkdirSync(join(start, '..'), { recursive: true, mode: 0o700 })
  for (const file of [start, clocks]) {
    const tmp = file + '.' + process.pid
    copyFileSync(new URL(file === start ? './start.sh' : './clocks.mjs', import.meta.url), tmp)
    chmodSync(tmp, 0o600)
    renameSync(tmp, file)
  }
  const tmp = plist + '.' + process.pid
  writeFileSync(tmp, xml, { flag: 'wx', mode: 0o600 })
  renameSync(tmp, plist)
  stop()
  ctl('bootstrap', domain, plist)
  console.log('Installed automatic collection for', frontend)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(...process.argv.slice(2))
}
