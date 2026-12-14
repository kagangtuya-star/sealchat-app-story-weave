import type { ChannelAppBackendContext, SealChatBackendApi } from '@sealchat/channel-app-sdk'
import type { Actor, BoardDocument } from './domain'
import { applyCommand, fail, initialDocument, snapshot, STORAGE_KEY } from './domain'

declare const sealchat: SealChatBackendApi

function actor(ctx: ChannelAppBackendContext): Actor {
  if (ctx.kind !== 'foreground' || !ctx.executionUser || !ctx.channelId) fail('USER_CONTEXT_REQUIRED', '需要频道内的真实用户会话。')
  const user = ctx.executionUser!
  return { id: user.id, canManage: user.canManageWorld === true || user.canManageChannel === true, canInteract: user.canSendMessage === true }
}

async function readDocument(): Promise<{ document: BoardDocument; revision: number }> {
  const stored = await sealchat.storage.get<BoardDocument>(STORAGE_KEY)
  if (!stored) return { document: initialDocument(), revision: 0 }
  if (stored.value.schemaVersion !== 1) fail('CONFIG_REQUIRED', '画板数据版本不受支持，请先迁移。')
  return { document: stored.value, revision: stored.revision }
}

sealchat.rpc.handle('board.get', async ctx => {
  const viewer = actor(ctx)
  const state = await readDocument()
  return snapshot(state.document, viewer)
})

// Optional lazy detail API; hidden and nonexistent nodes both return null.
sealchat.rpc.handle('board.node', async (ctx, input: { nodeId?: string }) => {
  const viewer = actor(ctx)
  const state = await readDocument()
  return snapshot(state.document, viewer).nodes.find(n => n.id === input?.nodeId) || null
})

sealchat.rpc.handle('board.command', async (ctx, input: unknown) => {
  const viewer = actor(ctx)
  for (let attempt = 0; attempt < 4; attempt++) {
    const state = await readDocument()
    const result = applyCommand(state.document, viewer, input)
    if (!result.duplicate) {
      try { await sealchat.storage.set(STORAGE_KEY, result.document, { ifRevision: state.revision }) }
      catch (error) {
        if ((error as { code?: string }).code === 'REVISION_CONFLICT' && attempt < 3) continue
        throw error
      }
    }
    const response = snapshot(result.document, viewer)
    // Sending the current revision again also repairs a lost notification on retry.
    try { await sealchat.events.publishChannel('board.changed', { version: result.document.version }) }
    catch { response.notificationPending = true }
    return response
  }
  return fail('REVISION_CONFLICT', '画板更新频繁，请刷新后重试。')
})
