import assert from 'node:assert/strict'
import test from 'node:test'
import { applyCommand, clone, exampleDocument as initialDocument, MAX_DOCUMENT_BYTES, normalizeRequest, snapshot, utf8Bytes } from '../backend/domain.ts'

const gm = { id: 'alice', canManage: true, canInteract: true }
const player = { id: 'bob', canManage: false, canInteract: true }
const spectator = { id: 'carol', canManage: false, canInteract: false }
const request = (requestId, command, expectedVersion) => ({ requestId, command, ...(expectedVersion === undefined ? {} : { expectedVersion }) })
const advance = (doc, delta, name = 'advance') => applyCommand(doc, gm, request(name, { type: 'adjust', nodeId: 'ritual', delta })).document
const at = (doc, id) => doc.board.nodes.find(node => node.id === id)
const errorCode = code => error => error.code === code

test('PL projection excludes hidden nodes, associated edges, rules and logs', () => {
  const doc = initialDocument()
  doc.log.push({ text: 'secret log: sealed', version: 0 })
  const publicView = snapshot(doc, player)
  assert.equal(publicView.nodes.length, 5)
  assert.equal(publicView.canManage, false)
  assert.equal(publicView.canUndo, false)
  assert.equal(JSON.stringify(publicView).includes('实验体苏醒'), false)
  assert.equal(JSON.stringify(publicView).includes('sealed'), false)
  assert.deepEqual(publicView.log, [])
  assert.ok(publicView.edges.every(edge => Object.keys(edge).sort().join(',') === 'id,label,source,target'))
  publicView.nodes[0].title = 'client mutation'
  assert.equal(doc.board.nodes[0].title, '仪式失控')
})

test('PL and spectator permissions are server actor decisions, not request fields', () => {
  const doc = initialDocument()
  assert.throws(() => applyCommand(doc, player, { ...request('spoof', { type: 'adjust', nodeId: 'ritual', delta: 1 }), canManage: true, userId: 'alice' }), errorCode('PERMISSION_DENIED'))
  assert.throws(() => applyCommand(doc, spectator, request('claim', { type: 'claim', nodeId: 'repair' })), errorCode('PERMISSION_DENIED'))
  assert.equal(at(doc, 'ritual').value, 4)
})

test('completion and threshold effects commit as one transaction; no repeated completion', () => {
  const original = initialDocument()
  const completed = advance(original, 2)
  assert.equal(at(completed, 'ritual').value, 6)
  assert.equal(at(completed, 'leak').value, 5)
  assert.equal(at(completed, 'sealed').hidden, false)
  assert.equal(completed.version, 1)
  assert.equal(at(original, 'ritual').value, 4)
  const repeated = advance(completed, 1, 'again')
  assert.equal(at(repeated, 'leak').value, 5)
})

test('undo restores linked values without claiming already disclosed information is secret again', () => {
  const completed = advance(initialDocument(), 2)
  const undone = applyCommand(completed, gm, request('undo', { type: 'undo' }, 1)).document
  assert.equal(at(undone, 'ritual').value, 4)
  assert.equal(at(undone, 'leak').value, 3)
  assert.equal(at(undone, 'sealed').hidden, false)
  assert.equal(snapshot(undone,gm).canRedo,true)
  assert.equal(snapshot(undone,gm).canUndo,false)
  assert.equal(undone.version, 2)
})

test('request retry is idempotent; request ID reuse with changed command is rejected', () => {
  const input = request('same-id', { type: 'adjust', nodeId: 'ritual', delta: 1 }, 0)
  const first = applyCommand(initialDocument(), gm, input).document
  const second = applyCommand(first, gm, input)
  assert.equal(second.duplicate, true)
  assert.equal(second.document.version, 1)
  assert.equal(at(second.document, 'ritual').value, 5)
  assert.throws(() => applyCommand(first, gm, request('same-id', { type: 'adjust', nodeId: 'ritual', delta: 2 })), errorCode('INVALID_PARAMS'))
})

test('stale edits are rejected, independent claims survive undo', () => {
  const changed = advance(initialDocument(), 1)
  assert.throws(() => applyCommand(changed, gm, request('stale', { type: 'move', nodeId: 'ritual', x: 2, y: 3 }, 0)), errorCode('REVISION_CONFLICT'))
  const claimed = applyCommand(changed, player, request('claim', { type: 'claim', nodeId: 'repair' }, 1)).document
  assert.equal(snapshot(claimed, gm).canUndo, true)
  const undone=applyCommand(claimed, gm, request('undo', { type: 'undo' })).document
  assert.equal(at(undone,'ritual').value,4)
  assert.deepEqual(at(undone,'repair').assignees,['bob'])
})

test('self and indirect cycles, repeated batch IDs, invalid node types and coordinates are rejected', () => {
  const doc = initialDocument()
  assert.throws(() => applyCommand(doc, gm, request('loop', { type: 'connect', source: 'leak', target: 'ritual', event: 'advance', action: 'advance', amount: 1 })), errorCode('INVALID_PARAMS'))
  assert.throws(() => applyCommand(doc, gm, request('self', { type: 'connect', source: 'ritual', target: 'ritual', event: 'advance', action: 'advance', amount: 1 })), errorCode('INVALID_PARAMS'))
  assert.throws(() => applyCommand(doc, gm, request('duplicate-node', { type: 'advance', nodeIds: ['ritual', 'ritual'], delta: 1 })), errorCode('INVALID_PARAMS'))
  assert.throws(() => applyCommand(doc, gm, request('note-progress', { type: 'adjust', nodeId: 'sealed', delta: 1 })), errorCode('INVALID_PARAMS'))
  assert.throws(() => normalizeRequest(request('coordinate', { type: 'move', nodeId: 'ritual', x: '5', y: 0 })), errorCode('INVALID_PARAMS'))
})

test('batch action runs rules against one atomic board and paused clocks stay unchanged', () => {
  const doc = initialDocument()
  const fixed = applyCommand(doc, gm, request('repair', { type: 'adjust', nodeId: 'repair', delta: 2 })).document
  assert.equal(at(fixed, 'ritual').paused, true)
  assert.equal(at(fixed, 'leak').paused, true)
  const next = applyCommand(fixed, gm, request('batch', { type: 'advance', nodeIds: ['ritual', 'leak', 'evacuation'], delta: 1 })).document
  assert.equal(at(next, 'ritual').value, 4)
  assert.equal(at(next, 'leak').value, 3)
  assert.equal(at(next, 'evacuation').value, 2)
})

test('claim records only authenticated actor and toggles only an available public goal', () => {
  const doc = initialDocument()
  const claimed = applyCommand(doc, player, request('claim', { type: 'claim', nodeId: 'evacuation', assignees: ['alice'] })).document
  assert.deepEqual(at(claimed, 'evacuation').assignees, ['bob'])
  const released = applyCommand(claimed, player, request('release', { type: 'claim', nodeId: 'evacuation' })).document
  assert.deepEqual(at(released, 'evacuation').assignees, [])
  assert.throws(() => applyCommand(doc, player, request('hidden', { type: 'claim', nodeId: 'sealed' })), errorCode('NOT_FOUND'))
  assert.throws(() => applyCommand(doc, player, request('crisis', { type: 'claim', nodeId: 'ritual' })), errorCode('INVALID_PARAMS'))
})

test('UTF-8 budget counts CJK and surrogate pairs, including history and receipts', () => {
  for (const value of ['abc', '中文', '☃', '𝄞', '中a𝄞文']) assert.equal(utf8Bytes(value), Buffer.byteLength(value, 'utf8'))
  const doc = initialDocument()
  doc.board.nodes[0].description = '雨'.repeat(MAX_DOCUMENT_BYTES / 3)
  const before = clone(doc)
  assert.throws(() => advance(doc, 1), errorCode('PAYLOAD_TOO_LARGE'))
  assert.deepEqual(doc, before)
})

test('rule-effect budget rejects an oversized cascade without partial domain mutation', () => {
  const doc = initialDocument()
  doc.board.edges = Array.from({ length: 33 }, (_, i) => ({ id: `large-${i}`, source: 'ritual', target: 'leak', event: 'advance', action: 'advance', amount: 1, label: 'test' }))
  const before = clone(doc)
  assert.throws(() => advance(doc, 1), errorCode('QUOTA_EXCEEDED'))
  assert.deepEqual(doc, before)
})
