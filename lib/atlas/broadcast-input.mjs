function validId(value) {return Number.isSafeInteger(value) && value !== 0;}

// Only the numeric private administrator and the explicitly configured source
// are trusted. Telegram usernames and forwarded sender labels grant no access.
export function parseBroadcastUpdate(update, adminId, sourceId) {
  if (!Number.isSafeInteger(update?.update_id) || !validId(adminId) || adminId<1) return null;
  const callback=update.callback_query;
  if (callback) {
    if (callback.from?.id!==adminId || callback.message?.chat?.type!=='private' || callback.message.chat.id!==adminId) return null;
    const campaign=/^atlas_campaign:(approve|cancel):(\d+):(\d+)$/.exec(callback.data || '');
    const match=campaign || /^atlas:(approve|cancel|edit|schedule|regenerate):(\d+):(\d+)$/.exec(callback.data || '');
    if (!match || !Number.isSafeInteger(Number(match[2])) || !Number.isSafeInteger(Number(match[3]))) return null;
    return {kind:campaign?'campaign_callback':'callback',action:match[1],id:Number(match[2]),version:Number(match[3]),callbackId:callback.id};
  }
  const message=update.channel_post ?? update.message;
  if (!message || !validId(message.chat?.id)) return null;
  const privateAdmin=message.chat.type==='private' && message.chat.id===adminId && message.from?.id===adminId;
  const privateAdminText=typeof message.text==='string'?message.text:typeof message.caption==='string'?message.caption:null;
  if (privateAdmin && typeof privateAdminText==='string') {
    const campaign=/^\/campaign(?:@[A-Za-z0-9_]+)?(?:\s+([\s\S]*))?$/i.exec(privateAdminText.trim());
    if (campaign) {
      const photo=Array.isArray(message.photo)?message.photo.at(-1)?.file_id:null;
      if (message.media_group_id || message.video || message.document || message.animation || message.audio || message.voice) return {kind:'campaign_rejected',reason:'Campaigns support one photo only; albums and other attachments are not supported.'};
      if (photo!==null && (typeof photo!=='string' || photo.length>256)) return {kind:'campaign_rejected',reason:'The photo identifier is invalid.'};
      return {kind:'campaign_command',updateId:update.update_id,actor:adminId,text:(campaign[1]||'').trim(),mediaType:photo?'photo':null,mediaId:photo||null};
    }
    const command=/^\/atlas_(edit|schedule)\s+(\d+)\s+(\d+)\s+([\s\S]+)$/.exec(privateAdminText.trim());
    if (command) {
      const id=Number(command[2]), version=Number(command[3]);
      if (!Number.isSafeInteger(id) || !Number.isSafeInteger(version)) return null;
      return {kind:'command',action:command[1],id,version,value:command[4].trim()};
    }
  }
  const authorizedSource=validId(sourceId) && message.chat.id===sourceId && (Boolean(update.channel_post) || message.from?.id===adminId);
  if (!privateAdmin && !authorizedSource) return null;
  const text=typeof message.text==='string'?message.text:message.caption;
  if (typeof text!=='string' || !/^#atlas_performance(?:\s|$)/i.test(text)) return null;
  if (message.document || message.animation || message.audio || message.voice || message.media_group_id) return {kind:'rejected',reason:'Unsupported media or album'};
  const photo=Array.isArray(message.photo)?message.photo.at(-1)?.file_id:null;
  const video=message.video?.file_id;
  if (photo && video) return {kind:'rejected',reason:'Multiple media types'};
  const mediaType=photo?'photo':video?'video':null, mediaId=photo||video||null;
  if ((mediaId!==null && (typeof mediaId!=='string' || mediaId.length>256)) || text.length>(mediaType?550:3100)) return {kind:'rejected',reason:'Report or media identifier is too long'};
  return {kind:'capture',updateId:update.update_id,sourceChat:message.chat.id,actor:privateAdmin?adminId:message.from?.id??message.chat.id,text,mediaType,mediaId};
}
