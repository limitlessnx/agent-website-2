import { getSocialBrand } from "@/lib/social";
import { getPrimaryLogoAsset } from "@/lib/social-brand-assets";
import { uploadSocialAsset, deleteSocialAsset } from "@/lib/social-assets";
import { requireTenant } from "@/lib/tenant";
import { socialMediaIdentity } from "@/lib/social-media-identity";
import { realtyBrandReadiness } from "@/lib/social-realty-brand";
import { WIDTH, HEIGHT, STATIC_GRAPHIC_STYLE, generateStaticGraphicCopy, renderSlide } from "@/lib/social-carousel-core";

export async function generateStaticGraphicForPost(postId: string) {
  const { supabase, organizationId } = await requireTenant();
  const brand = await getSocialBrand();
  if (!brand) throw new Error("A Social Brand is required before generating graphics.");

  const { data: post, error } = await supabase
    .from("social_posts")
    .select("id,brand_id,title,caption,format,status,content,metadata,updated_at")
    .eq("organization_id", organizationId)
    .eq("id", postId)
    .single();
  if (error) throw error;
  if (post.brand_id !== brand.id) throw new Error("Post and active Social Brand do not match.");
  if (post.format !== "image") throw Error("Only image posts use the standalone graphic generator.");
  if (!["draft","review","approved"].includes(post.status)) throw Error("Scheduled and published graphics cannot be regenerated.");
  const identity=socialMediaIdentity(brand);
  if(identity){const readiness=await realtyBrandReadiness(supabase,brand);if(!readiness.ready)throw Error(readiness.blockers.join(" "));}
  const content = (post.content || {}) as Record<string, unknown>;
  const metadata = (post.metadata || {}) as Record<string, unknown>;
  const hook=String(content.hook||metadata.hook||post.title||"");
  const pillar=String(content.content_pillar||content.pillar||metadata.pillar||(identity?"Nigerian real estate":"Business insights"));
  const logo=await getPrimaryLogoAsset(brand.id);
  if(identity&&(!logo?.signed_url||logo.social_asset_id!==identity.logoAssetId))throw Error("Register the approved primary logo before rendering.");
  const slide=await generateStaticGraphicCopy({title:post.title||"",hook,caption:post.caption||"",pillar,cta:String(content.cta||""),realty:Boolean(identity)});
  const response=await renderSlide({brandName:brand.name,logoUrl:logo?.signed_url||null,identity,slide,index:1,total:1,pillar,standalone:true});
  const bytes=new Uint8Array(await response.arrayBuffer());

  const asset=await uploadSocialAsset({
    postId:post.id,brandId:post.brand_id,assetType:"image",source:"system",
    fileName:`${identity?"limitless-realty":"fluxknight"}-static-${post.id}.png`,
    mimeType:"image/png",body:bytes,sizeBytes:bytes.byteLength,width:WIDTH,height:HEIGHT,
    metadata:{renderer:"next-image-response-v1",template:STATIC_GRAPHIC_STYLE,generated_from:{hook,pillar,headline:slide.headline,body:slide.body,...(slide.hookScene?{hookScene:slide.hookScene}:{})},...(identity?{media_identity:identity}:{}),storage_policy:"supabase-only"}
  });
  const existingAssetIds=Array.isArray(metadata.media_assets)?metadata.media_assets:[];
  const {data:updated,error:updateError}=await supabase.from("social_posts").update({
    status:"review",approved_at:null,
    metadata:{...metadata,media_assets:[...existingAssetIds,asset.id],primary_asset_id:asset.id,static_graphic_template:STATIC_GRAPHIC_STYLE}
  }).eq("organization_id",organizationId).eq("brand_id",brand.id).eq("id",post.id).eq("status",post.status).eq("updated_at",post.updated_at).select("id").maybeSingle();
  if(updateError||!updated){
    await deleteSocialAsset(asset.id).catch(()=>{});
    throw updateError||Error("The post changed while generating. The previous graphic has been preserved.");
  }
  return asset;
}
