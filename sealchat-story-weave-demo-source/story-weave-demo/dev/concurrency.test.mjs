import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { startDev } from '@sealchat/cli'

// This is a real SDK/DevRuntime test, not a mock of the command reducer.
// Run `npm run build` once first. The published CLI creates its own isolated
// in-memory world and uses port 0, so an existing interactive Dev Host is safe.
const projectDir = fileURLToPath(new URL('../', import.meta.url))
const appDir = path.join(projectDir, 'dist/frontend')

async function withRuntime(run) {
  assert.ok(existsSync(path.join(appDir, 'index.html')), 'Run npm run build before concurrency tests.')
  const dev = await startDev(projectDir, { static: true, appDir, port: 0 })
  const sdkClients = []
  try {
    const world = dev.runtime.worlds.get('magaambya')
    assert.ok(world, 'scenario world exists')
    const instance = world.instances.get('story-weave')
    assert.ok(instance, 'scenario app instance exists')
    function open(userId) {
      const virtualClient = [...dev.runtime.clients].find(client => client.user.id === userId)
      assert.ok(virtualClient, `scenario client ${userId} exists`)
      const { client } = virtualClient.openApp(instance)
      sdkClients.push(client)
      return client
    }
    await run({ world, open })
  } finally {
    for (const client of sdkClients) client.close()
    await dev.close()
  }
}

test('simultaneous claims from two real users preserve both assignments', { timeout: 20000 }, async () => {
  await withRuntime(async ({ open }) => {
    const alice = open('alice')
    const bob = open('bob')
    await Promise.all([
      alice.backend.call('board.command', { requestId: 'alice-claim', command: { type: 'claim', nodeId: 'evacuation' } }),
      bob.backend.call('board.command', { requestId: 'bob-claim', command: { type: 'claim', nodeId: 'evacuation' } }),
    ])
    const view = await bob.backend.call('board.get', {})
    assert.deepEqual(view.nodes.find(node => node.id === 'evacuation').assignees.slice().sort(), ['alice', 'bob'])
    assert.equal(view.version, 2)
  })
})

test('simultaneous retries through separate SDK sessions apply a request only once', { timeout: 20000 }, async () => {
  await withRuntime(async ({ open }) => {
    const aliceTabOne = open('alice')
    const aliceTabTwo = open('alice')
    const request = { requestId: 'same-committed-request', expectedVersion: 0, command: { type: 'adjust', nodeId: 'ritual', delta: 1 } }
    const responses = await Promise.all([
      aliceTabOne.backend.call('board.command', request),
      aliceTabTwo.backend.call('board.command', request),
    ])
    assert.deepEqual(responses.map(response => response.version), [1, 1])
    const view = await aliceTabTwo.backend.call('board.get', {})
    assert.equal(view.nodes.find(node => node.id === 'ritual').value, 5)
    assert.equal(view.nodes.find(node => node.id === 'leak').value, 3)
    assert.equal(view.version, 1)
  })
})

test('two GMs editing the same expected version produce one commit and one conflict', { timeout: 20000 }, async () => {
  await withRuntime(async ({ world, open }) => {
    world.setChannelManager('bob', 'raincourt', true)
    const alice = open('alice')
    const bob = open('bob')
    assert.equal((await bob.backend.call('board.get', {})).canManage, true)
    const results = await Promise.allSettled([
      alice.backend.call('board.command', { requestId: 'alice-edit', expectedVersion: 0, command: { type: 'adjust', nodeId: 'ritual', delta: 1 } }),
      bob.backend.call('board.command', { requestId: 'bob-edit', expectedVersion: 0, command: { type: 'adjust', nodeId: 'ritual', delta: 2 } }),
    ])
    const successes = results.filter(result => result.status === 'fulfilled')
    const failures = results.filter(result => result.status === 'rejected')
    assert.equal(successes.length, 1)
    assert.equal(failures.length, 1)
    assert.equal(failures[0].reason.code, 'REVISION_CONFLICT')
    const view = await alice.backend.call('board.get', {})
    assert.equal(view.version, 1)
    assert.deepEqual(view.nodes, successes[0].value.nodes)
  })
})
