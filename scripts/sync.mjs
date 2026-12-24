import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import { resolve, join } from 'node:path'
import { git, pack } from './package.mjs'

process.chdir(git('rev-parse','--show-toplevel'))
const state = resolve(git('rev-parse','--git-dir'))
const archive = resolve('aegis-docs','Extension Archive')
const index = join(archive,'Build Index.csv')
const lock = join(state,'argus-sync.lock')
function log(message) {
  console.log(message)
  fs.appendFileSync(join(state,'argus-sync.log'),new Date().toISOString()+' '+message+'\n')
}
function cleanMain() {
  return git('branch','--show-current') === 'main' &&
    !git('status','--porcelain','--untracked-files=normal') &&
    !['MERGE_HEAD','CHERRY_PICK_HEAD','REVERT_HEAD','rebase-merge','rebase-apply','sequencer'].some(p=>fs.existsSync(join(state,p)))
}
function sync() {
  const updateCheckout = cleanMain()
  git('fetch','--no-tags','origin','refs/heads/main:refs/remotes/origin/main')
  const target = git('rev-parse','origin/main')
  if (updateCheckout && cleanMain()) {
    git('merge-base','--is-ancestor','HEAD',target)
    if (target !== git('rev-parse','HEAD'))
      git('merge','--ff-only','--no-overwrite-ignore',target)
    if (git('rev-parse','HEAD') !== target || !cleanMain()) throw Error('Checkout changed')
  } else {
    log('Archive only: leaving checkout unchanged on '+(git('branch','--show-current') || 'detached HEAD'))
  }
  if (git('ls-tree',target,'--','aegis-docs')) throw Error('Remote tracks private directory')
  git('check-ignore','--',index)
  if (git('ls-files','aegis-docs')) throw Error('Private directory must be untracked')
  fs.mkdirSync(archive,{recursive:true})
  let csv = fs.existsSync(index) ? fs.readFileSync(index,'utf8') : 'Build,Label,Manifest,Source date,Folder,Commit,Archives\r\n'
  const rows = csv.trim().split(/\r?\n/)
  if (rows[0] !== 'Build,Label,Manifest,Source date,Folder,Commit,Archives') throw Error('Unexpected archive index')
  let build = rows.length-1
  const previous = rows.at(-1).split(',')[5]
  if (build && (!/^[a-f0-9]{40}$/.test(previous) || Number(rows.at(-1).split(',')[0]) !== build))
    throw Error('Check last archive row')
  if (build) git('merge-base','--is-ancestor',previous,target)
  const commits = build ? git('rev-list','--reverse','--first-parent',previous+'..'+target,'--','aegis-extension',':(exclude)aegis-extension/tests').split('\n').filter(Boolean) : [target]
  for (const id of commits) {
    const date = git('show','-s','--format=%cs',id)
    const temp = fs.mkdtempSync(join(archive,'.staging-'))
    try {
      const version = pack(id,temp)
      const label = 'AEGIS_v'+version+'_'+id.slice(0,10)
      const folder = String(++build).padStart(2,'0')+' - '+label
      const dest = join(archive,folder)
      if (fs.existsSync(dest)) throw Error('Archive already exists: '+folder)
      const source = join(temp,'Source')
      fs.mkdirSync(source)
      const tar = join(temp,'source.tar')
      git('archive','--format=tar','--output='+tar,id+':aegis-extension')
      execFileSync('tar',['-xf',tar,'-C',source],{windowsHide:true})
      fs.unlinkSync(tar)
      fs.renameSync(join(temp,'AEGIS.zip'),join(temp,label+'.zip'))
      fs.unlinkSync(join(temp,'AEGIS.zip.sha256'))
      if (!csv.endsWith('\n')) csv+='\r\n'
      csv += [build,label,version,date,folder,id,label+'.zip'].join(',')+'\r\n'
      const next = index+'.'+id+'.tmp'
      fs.writeFileSync(next,csv,{flag:'wx'})
      fs.renameSync(temp,dest)
      try { fs.renameSync(next,index) }
      catch (error) {
        fs.renameSync(dest,temp)
        fs.unlinkSync(next)
        throw error
      }
      log('Archived '+folder)
    } finally { fs.rmSync(temp,{recursive:true,force:true}) }
  }
  log('Archive current through origin/main '+target)
}
try {
  fs.mkdirSync(lock)
  try { sync() } finally { fs.rmdirSync(lock) }
} catch (error) {
  log('Sync failed: '+error.message)
  process.exitCode=1
}
