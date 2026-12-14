import type {ChannelEmbedClient} from '@sealchat/channel-app-sdk'
type Snapshot=Awaited<ReturnType<ChannelEmbedClient['characterCard']['getSnapshot']>>

// Keep card attributes and avatar URLs out of the board and third-party requests.
export function characterLabel(snapshot:Snapshot,id:string) {
  if (!id || snapshot?.identityId!==id || snapshot.identity?.id!==id || !snapshot.card) return ''
  const name=snapshot.card.name?.trim() || snapshot.identity.displayName?.trim()
  return name?.slice(0,80) || ''
}
