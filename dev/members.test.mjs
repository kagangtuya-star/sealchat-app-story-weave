import test from 'node:test'
import assert from 'node:assert/strict'
import {memberLabels} from '../frontend/session/memberLabels.ts'
import {applyCommand,exampleDocument} from '../backend/domain.ts'

test('duplicate names and missing names get distinguishable suffixes',()=>{
  const ids=['a1234','b1234','unknown1234','other1234','c']
  const names=new Map([['a1234','小林'],['b1234','小林'],['c','小月']])
  const labels=memberLabels(ids,names)
  assert.equal(new Set(labels.values()).size,5)
  assert.equal(labels.get('c'),'小月')
  assert.match(labels.get('a1234'),/^小林 · /)
  assert.match(labels.get('other1234'),/^未知成员 · /)
})

test('batch access preserves distinct rights, rejects stale edits and enforces 32 grants',()=>{
  const gm={id:'gm',canManage:true,canInteract:true}
  const grants=Array.from({length:32},(_,i)=>({user:'u'+i,move:i!==0,advance:i===0}))
  const command={type:'access',nodeId:'ritual',hidden:true,grants}
  const doc=exampleDocument()
  const run=(d,id)=>applyCommand(d,gm,{command,expectedVersion:doc.version,requestId:id})
  const next=run(doc,'batch').document
  assert.deepEqual(next.board.nodes.find(n=>n.id==='ritual').grants,grants)
  assert.throws(()=>run(next,'stale'),{code:'REVISION_CONFLICT'})
  grants.push({user:'extra',move:false,advance:false})
  assert.throws(()=>run(doc,'overflow'),{code:'INVALID_PARAMS'})
})
