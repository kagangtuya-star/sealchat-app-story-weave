import test from 'node:test'
import assert from 'node:assert/strict'
import {imageUrl} from '../frontend/session/attachment.ts'
import {parseFile,portable} from '../backend/portable.ts'
import {initialDocument,applyCommand} from '../backend/domain.ts'

test('images migrate only with known public IDs and never use serialized URLs',()=>{
  const image={attachmentId:'photo',url:'https://untrusted.invalid/api/v1/attachment/photo'}
  const {document}=applyCommand(initialDocument(),{id:'gm',canManage:true,canInteract:true},
    {requestId:'image',expectedVersion:0,command:{type:'image',x:0,y:0,title:'照片',image}})
  const known=new Set(['photo'])
  assert.doesNotMatch(JSON.stringify(document),/untrusted/)
  const file=portable(document.board,'obsidian',true,[],known)
  assert.throws(()=>parseFile(file),{code:'INVALID_PARAMS'})
  for (const patch of [{hidden:true},{image},{image:{attachmentId:'unknown'}},{type:'person'},{crop:{x:1,y:1,zoom:410}}]) {
    const copy=structuredClone(file)
    Object.assign(copy.board.nodes[0],patch)
    assert.throws(()=>parseFile(copy,known),{code:'INVALID_PARAMS'})
  }
})
test('only matching host metadata for supported images can supply a display URL',async()=>{
  const url='https://host.invalid/api/v1/attachment/photo?v=2'
  const resolve=patch=>imageUrl({get:async()=>({attachmentId:'photo',mimeType:'image/png',url,...patch})},'photo')
  assert.equal(await resolve({}),url)
  const prefixed=url.replace('/api/','/chat/api/')
  assert.equal(await resolve({url:prefixed}),prefixed)
  for (const patch of [{attachmentId:'other'},{mimeType:'image/svg+xml'},{url:'data:text/html,hello'},{url:url.replace('photo','other')}])
    await assert.rejects(resolve(patch))
  await assert.rejects(imageUrl({get:async()=>{throw Error('revoked')}},'photo'),/revoked/)
})
