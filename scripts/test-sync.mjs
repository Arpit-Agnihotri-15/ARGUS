import fs from 'node:fs'
import os from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const temp = fs.mkdtempSync(join(os.tmpdir(),'ARGUS test '))
const remote = join(temp,'remote')
const clone = join(temp,'clone')
const run = (cwd,...args) => execFileSync('git',args,{cwd,encoding:'utf8'}).trim()
const sync = () => execFileSync(process.execPath,[fileURLToPath(new URL('./sync.mjs',import.meta.url))],{cwd:clone,encoding:'utf8'})
const archive = join(clone,'aegis-docs','Extension Archive')
const index = () => fs.readFileSync(join(archive,'Build Index.csv'),'utf8')
try {
  run(temp,'init','-q','-b','main',remote)
  fs.cpSync('aegis-extension',join(remote,'aegis-extension'),{recursive:true})
  fs.writeFileSync(join(remote,'.gitignore'),'/aegis-docs/\n')
  const commit = () => {
    run(remote,'add','.')
    run(remote,'-c','user.name=Fixture','-c','user.email=test@example.invalid','commit','-qm','test')
  }
  commit()
  run(temp,'clone','-q',remote,clone)
  sync()
  const first = index()
  fs.writeFileSync(join(remote,'README.md'),'site')
  commit()
  sync()
  assert.equal(index(),first)
  for (let i=0;i<2;i++) {
    fs.appendFileSync(join(remote,'aegis-extension','content.js'),'\n// test '+i)
    commit()
    if (i === 0) {
      fs.writeFileSync(join(clone,'local'),'keep')
      assert.match(sync(),/Archive only/)
      assert.equal(fs.readFileSync(join(clone,'local'),'utf8'),'keep')
      assert.equal(index().trim().split('\n').length,3)
      fs.unlinkSync(join(clone,'local'))
    }
  }
  run(clone,'switch','-qc','feature')
  const before = run(clone,'rev-parse','HEAD')
  assert.match(sync(),/Archive only/)
  assert.equal(run(clone,'rev-parse','HEAD'),before)
  assert.equal(run(clone,'branch','--show-current'),'feature')
  const result = index()
  assert(result.startsWith(first))
  assert.equal(result.trim().split('\n').length,4)
  const row = result.trim().split('\n').at(-1).split(',')
  assert(fs.existsSync(join(archive,row[4],'Source','manifest.json')))
  assert(fs.existsSync(join(archive,row[4],row[6])))
  run(clone,'switch','-q','main')
  sync()
  assert.equal(run(clone,'rev-parse','HEAD'),run(remote,'rev-parse','HEAD'))
  assert.equal(index(),result)
  console.log('PASS archive, website skip, dirty checkout, feature branch, catch-up and deduplication')
} finally { fs.rmSync(temp,{recursive:true,force:true}) }
