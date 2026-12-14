import type {ChannelEmbedClient} from '@sealchat/channel-app-sdk'

export const imageType=(type:string)=>['image/png','image/jpeg','image/webp'].includes(type)

// Only the host can resolve a stored ID. Never use a URL from a board or backup.
export async function imageUrl(api:ChannelEmbedClient['attachments'],id:string) {
  const item=await api.get(id)
  const url=new URL(item.url)
  if (item.attachmentId!==id || !imageType(item.mimeType) || !/^[\w-]+$/.test(id) ||
      !['http:','https:'].includes(url.protocol) || url.username || url.password ||
      !url.pathname.endsWith(`/api/v1/attachment/${id}`)) throw Error('图片附件不可用')
  return url.href
}
