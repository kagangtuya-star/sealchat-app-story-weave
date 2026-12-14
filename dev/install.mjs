import {mkdtemp,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {spawnSync} from 'node:child_process'

if (!process.argv[2]) throw Error('Usage: node dev/install.mjs <sealchat repo>')
const cwd=resolve(process.argv[2])
const dir=await mkdtemp(join(tmpdir(),'story-install-'))
try {
  const overlay=join(dir,'overlay.json')
  await writeFile(overlay,JSON.stringify({Replace:{
    [join(cwd,'service','story_weave_local_test.go')]:fileURLToPath(new URL('install_test.go',import.meta.url)),
  }}))
  const result=spawnSync('go',['test','-mod=readonly','-overlay',overlay,'./service','-run','^TestStoryWeavePackage$','-count=1','-v'],{
    cwd,stdio:'inherit',env:{...process.env,GOPROXY:'off',GOTOOLCHAIN:'local',STORY_ROOT:fileURLToPath(new URL('../',import.meta.url))},
  })
  if(result.error) throw result.error
  process.exitCode=result.status??1
} finally { await rm(dir,{recursive:true,force:true}) }
