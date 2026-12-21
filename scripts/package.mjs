import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

export function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8', timeout: 120000, windowsHide: true,
    env: {...process.env, GIT_TERMINAL_PROMPT:'0', GCM_INTERACTIVE:'never'} }).trim()
}

export function pack(commit, dir, tag) {
  const tree = commit + ':aegis-extension'
  const m = JSON.parse(git('show', tree + '/manifest.json'))
  if (!/^\d+(\.\d+){1,3}$/.test(m.version) || m.manifest_version !== 3 ||
      (tag && tag !== 'v' + m.version)) throw Error('Invalid manifest or mismatched tag')
  const roots = ['manifest.json','background.js','content.js','icons','lib','styles','popup','ai/aegis_phishing_model.json']
  const files = git('ls-tree','-r',tree,'--',...roots).split('\n').map(line => {
    const [meta, name] = line.split('\t')
    if (!meta.startsWith('100') || !/^[\w./-]+\.(js|css|html|png|svg|webp|json|woff2)$/.test(name))
      throw Error('Review unexpected package entry: ' + line)
    return name
  })
  for (const file of [m.background.service_worker, m.action.default_popup, ...Object.values(m.icons),
    ...m.content_scripts.flatMap(s => [...s.js, ...(s.css || [])]), roots.at(-1), 'popup/popup.js','popup/popup.css'])
    if (!files.includes(file)) throw Error('Missing runtime file: ' + file)
  mkdirSync(dir,{recursive:true})
  const zip = 'AEGIS.zip'
  git('archive','--format=zip','--output='+join(dir,zip),tree,'--',...files)
  const hash = createHash('sha256').update(readFileSync(join(dir,zip))).digest('hex')
  writeFileSync(join(dir,zip+'.sha256'),hash+'  '+zip+'\n')
  return m.version
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  console.log(pack('HEAD',resolve('dist'),process.argv[2]))
