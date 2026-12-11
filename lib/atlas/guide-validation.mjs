export const guideSteps=['register','account','funding','connect'];
export function validateAtlasGuide(step,instruction,mediaUrl) {
  if(!guideSteps.includes(step) || typeof instruction!=='string' || instruction.length>500 || typeof mediaUrl!=='string') return false;
  // Credentials, returns, deposits to third parties, URLs and numerical terms
  // stay in the fixed reviewed guidance rather than editable free text.
  if(/\d|https?:|www\.|@|password|passcode|otp|one.?time|identity|passport|private.?key|seed.?phrase|guarantee|profit|return|risk.?free|send\s+(?:money|funds)/i.test(instruction)) return false;
  if(!mediaUrl) return true;
  try {const url=new URL(mediaUrl);return url.protocol==='https:' && !url.username && !url.password && !url.port && ['lirunex.com','client.lirunex.com','gencouv.com'].includes(url.hostname) && mediaUrl.length<=1000;}
  catch {return false;}
}
