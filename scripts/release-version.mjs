import { pathToFileURL } from 'node:url'
import { git } from './package.mjs'

function parts(version) {
  if (typeof version !== 'string' || !/^(0|[1-9]\d*)(\.(0|[1-9]\d*)){1,3}$/.test(version))
    throw Error('Expected a numeric extension version: ' + version)
  const values = version.split('.').map(Number)
  if (values.some(n => n > 65535) || !values.some(Boolean))
    throw Error('Invalid extension version: ' + version)
  return values
}

export function releaseTag(before, after) {
  const old = parts(before)
  const next = parts(after)
  for (let i = 0; i < 4; i++) {
    const delta = (next[i] ?? 0) - (old[i] ?? 0)
    if (delta < 0) throw Error('Extension version decreased')
    if (delta > 0) return 'v' + after
  }
  return ''
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const read = ref => JSON.parse(git('show', ref + ':aegis-extension/manifest.json')).version
  console.log('tag=' + releaseTag(read(process.argv[2]), read('HEAD')))
}
