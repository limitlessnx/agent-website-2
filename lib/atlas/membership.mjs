export function parseMembershipUpdate(update, communityId) {
  const event=update?.chat_member;
  if(!Number.isSafeInteger(update?.update_id) || !Number.isSafeInteger(communityId) || communityId===0 || event?.chat?.id!==communityId) return null;
  if(!Number.isSafeInteger(event.date) || event.date<1356998400 || event.date>Math.floor(Date.now()/1000)+300) return null;
  const member=event.new_chat_member, id=member?.user?.id;
  if(!Number.isSafeInteger(id) || id<1 || member.user.is_bot) return null;
  const status=member.status;
  if(!['creator','administrator','member','restricted','left','kicked'].includes(status)) return null;
  if(status==='restricted' && typeof member.is_member!=='boolean') return null;
  const isMember=['creator','administrator','member'].includes(status) || (status==='restricted' && member.is_member);
  const old=event.old_chat_member;
  const wasOutside=old?.status==='left' || old?.status==='kicked' || (old?.status==='restricted' && old.is_member===false);
  return {chatId:id,updateId:update.update_id,isMember,didJoin:isMember && wasOutside,eventAt:new Date(event.date*1000).toISOString()};
}
