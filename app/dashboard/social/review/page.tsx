import { transitionSocialPostAction } from "@/app/dashboard/social/actions";
import { MediaActionForm } from "@/app/dashboard/social/review/MediaActionForm";
import Link from "next/link";
import { generateCarouselAction } from "@/app/dashboard/social/carousels/actions";
import { generateStaticGraphicAction } from "@/app/dashboard/social/graphics/actions";
import {
  approveSocialPostReviewAction,
  pauseFluxInstagramAutomationAction,
  approveReelVoiceReviewAction,
  selectReelMusicAction,
  rejectSocialPostReviewAction,
  updateSocialPostReviewAction,
} from "@/app/dashboard/social/review/actions";
import { generateReelPlanAction, renderReelAction } from "@/app/dashboard/social/video/actions";
import { createSocialAssetSignedUrl, listSocialAssets } from "@/lib/social-assets";
import { getSocialReviewReadiness } from "@/lib/social-review";
import { socialWeekStart, validSocialWeek } from "@/lib/social-week";
import { DAILY_BRAND, DAILY_ORGANIZATION } from "@/lib/social-daily-policy";
import { getSocialBrand, listSocialPosts } from "@/lib/social";
import { isMusicOnlyPilotPost } from "@/lib/social-reel-music-only";
import { isRealtySocialBrand } from "@/lib/social-real-estate-policy";
import styles from "./review.module.css";
import { ReviewSubmitButton } from "./ReviewSubmitButton";
import { ReviewStatusRefresh } from "./ReviewStatusRefresh";
import { CarouselMediaPreview } from "./CarouselMediaPreview";

const inputStyle = {
  width: "100%",
  padding: "10px 12px",
  borderRadius: 10,
  border: "1px solid var(--admin-border, #2d2d35)",
  background: "transparent",
  color: "inherit",
} as const;

const textareaStyle = { ...inputStyle, minHeight: 110, resize: "vertical" as const };

function contentString(content: Record<string, unknown>, key: string) {
  const value = content?.[key];
  return typeof value === "string" ? value : "";
}

export default async function SocialReviewPage({ searchParams }: { searchParams: Promise<{ week?: string }> }) {
  const { week: requestedWeek } = await searchParams;
  const selectedWeek = requestedWeek === "all" ? "all" : validSocialWeek(requestedWeek) ? requestedWeek : socialWeekStart();
  const [allPosts, allAssets, brand] = await Promise.all([listSocialPosts(200), listSocialAssets(), getSocialBrand()]);
  const automatic = (brand?.metadata.daily_publishing as { enabled?: boolean } | undefined)?.enabled === true;
  const realty = isRealtySocialBrand(brand);
  const autoApproval = brand?.organization_id === DAILY_ORGANIZATION && brand?.id === DAILY_BRAND &&
    (brand.metadata?.automatic_approval as {enabled?:boolean} | undefined)?.enabled === true;
  const weeks = [...new Set([socialWeekStart(), ...allPosts.map((post) => String(post.content?.week_start || "")).filter(validSocialWeek)])].sort().reverse();
  const weeklyPosts = allPosts.filter((post) => selectedWeek === "all" || post.content?.week_start === selectedWeek);
  const posts = weeklyPosts.filter((post) => ["draft", "review", "approved"].includes(post.status))
    .sort((a, b) => Number(a.content?.planned_index || 999) - Number(b.content?.planned_index || 999));
  const licensedTracks = allAssets.filter((asset) => asset.asset_type === "audio" && asset.status === "ready" && asset.metadata?.licensed_for_social_usage === true);

  const assetsByPost = new Map<string, typeof allAssets>();
  for (const asset of allAssets) {
    if (!asset.post_id || asset.status !== "ready") continue;
    const current = assetsByPost.get(asset.post_id) || [];
    current.push(asset);
    assetsByPost.set(asset.post_id, current);
  }

  const signedUrls = new Map<string, string>();
  await Promise.all(
    allAssets
      .filter((asset) => asset.status === "ready" && asset.post_id)
      .map(async (asset) => {
        try {
          signedUrls.set(asset.id, await createSocialAssetSignedUrl(asset.id, 3600));
        } catch {
          // Keep review usable even if one preview URL cannot be generated.
        }
      }),
  );

  return (
    <main className={`admin-page ${styles.reviewPage}`}>
      <header className="admin-page-header">
        <div>
          <p className="admin-kicker">{brand?.name || "Fluxknight"} Social · Review</p>
          <h1>Review & Approval</h1>
          <p>Review copy and creative together. Edits invalidate prior approval; only media-complete posts can be approved.</p>
        </div>
        <Link href="/dashboard/social/posts" className="admin-status">All posts</Link>
      </header>

      <section className="admin-panel" aria-label="Weekly post review">
        <form method="get" style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center", padding: 16 }}>
          <label>Week starting (UTC) <select name="week" defaultValue={selectedWeek} style={inputStyle}>
            {weeks.map((week) => <option key={week} value={week}>{week}</option>)}
            <option value="all">All weeks and standalone posts</option>
          </select></label>
          <button type="submit" className="admin-status">Show posts</button>
          <span>{weeklyPosts.length} posts · {weeklyPosts.filter((post) => post.status === "scheduled").length} scheduled · {weeklyPosts.filter((post) => post.status === "published").length} published · {posts.filter((post) => post.status === "approved").length} approved · {posts.filter((post) => post.status === "draft").length} drafts</span>
          <Link href="/dashboard/social/calendar">View publishing calendar</Link>
          <Link href="/dashboard/social/create">{realty ? "Prepare new drafts" : "Prepare this week"}</Link>
        </form>
        <p style={{ padding: "0 16px" }}>Review each post, approve it or return it to draft with feedback. {automatic ? "Approved Instagram posts join the daily publishing queue for the next available 6 p.m. WAT slot." : "Approval does not publish it."}</p>
        {autoApproval ? <form action={pauseFluxInstagramAutomationAction} style={{padding:"0 16px 12px"}}><button type="submit" className="admin-status">Pause automatic approval</button></form> : null}
        <div className={`admin-list ${styles.reviewQueue}`}>
          {posts.map((post) => {
            const readiness = getSocialReviewReadiness(post);
            const postAssets = assetsByPost.get(post.id) || [];
            const hook = contentString(post.content, "hook");
            const cta = contentString(post.content, "cta");
            const decision = post.metadata?.automatic_approval as { result?:string; reason?:string } | undefined;
            const rejection = typeof post.metadata?.review_rejection_reason === "string" ? post.metadata.review_rejection_reason : "";
            const activeCarouselIds = Array.isArray(post.metadata?.carousel_asset_ids)
              ? post.metadata.carousel_asset_ids.filter((id): id is string => typeof id === "string") : [];
            const carouselAssets = postAssets
              .filter((asset) => asset.asset_type === "carousel_slide" && activeCarouselIds.includes(asset.id))
              .sort((a, b) => activeCarouselIds.indexOf(a.id) - activeCarouselIds.indexOf(b.id));
            const carouselRenderStatus = String(post.metadata?.carousel_render_status || "");
            const carouselRenderError = typeof post.metadata?.carousel_render_error === "string"
              ? post.metadata.carousel_render_error : "";
            const videoAsset = postAssets.find((asset) => asset.id === post.metadata?.reel_asset_id && ["reel", "video"].includes(asset.asset_type));
            const imageAsset = postAssets.find((asset) => asset.id === post.metadata?.primary_asset_id && ["image", "thumbnail", "story"].includes(asset.asset_type));
            const visibleCarouselAssets = carouselAssets.filter((asset) => signedUrls.has(asset.id));
            const completeCarouselSet = activeCarouselIds.length >= 2 && new Set(activeCarouselIds).size === activeCarouselIds.length && carouselAssets.length === activeCarouselIds.length;
            const mediaPreviewReady = post.format === "text" ||
              (post.format === "carousel" && completeCarouselSet && visibleCarouselAssets.length === activeCarouselIds.length) ||
              (["image", "story"].includes(post.format) && Boolean(imageAsset && signedUrls.has(imageAsset.id))) ||
              (["reel", "video"].includes(post.format) && Boolean(videoAsset && signedUrls.has(videoAsset.id)));
            const approvalReady = readiness.ready && mediaPreviewReady;
            const hasPlan = Boolean(post.metadata?.reel_plan);
            const renderStatus = String(post.metadata?.reel_render_status || "");
            const isReel = ["reel", "video"].includes(post.format);
            const voiceReviewStatus = String(post.metadata?.reel_voice_review_status || "pending");
            const musicReady = post.metadata?.reel_music_status === "ready";
            const voiceVerified = post.metadata?.reel_audio_verified === true;
            const narrationAssetIds = Array.isArray(post.metadata?.reel_narration_asset_ids)
              ? post.metadata.reel_narration_asset_ids.filter((id): id is string => typeof id === "string") : [];
            const renderError = typeof post.metadata?.reel_render_error === "string" ? post.metadata.reel_render_error : "";
            const isRendering = ["queued", "rendering"].includes(renderStatus);
            const voiceAssets = postAssets
              .filter((asset) => asset.asset_type === "audio" && narrationAssetIds.includes(asset.id))
              .sort((a, b) => Number(a.metadata?.scene_index || 0) - Number(b.metadata?.scene_index || 0));

            return (
              <article key={post.id} className={`admin-panel ${styles.reviewCard}`}>
                <div className={`admin-panel-header ${styles.reviewHeader}`}>
                  <div>
                    <h2>{post.title || "Untitled post"}</h2>
                    {Array.isArray(post.content?.source_links) && post.content.source_links.length > 0 ? <aside aria-label="Research sources"><strong>Research sources</strong><p>Coverage researched {String(post.content.research_observed_at || "")}. Topic candidates; popularity is not independently measured.</p><ul>{(post.content.source_links as {url:string;title:string}[]).filter(source=>typeof source.url==="string" && source.url.startsWith("https://")).map(source=><li key={source.url}><a href={source.url} target="_blank" rel="noopener noreferrer" style={{overflowWrap:"anywhere"}}>{source.title}</a></li>)}</ul></aside> : null}
                    {typeof post.content?.manual_idea === "string" ? <details><summary>Original post idea</summary><p style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{post.content.manual_idea}</p></details> : null}
                    <p>{post.format} · {post.platforms.join(", ")} · {post.status}</p>
                  </div>
                  <span className={approvalReady ? styles.readinessReady : styles.readinessPending}>
                    {approvalReady ? "Preview ready" : "Preview required"}
                  </span>
                </div>

                {decision?.result === "held" ? <p role="status"><strong>Automatic approval held:</strong> {decision.reason}</p> : null}
                {rejection ? (
                  <div className="admin-list-row" style={{ marginBottom: 14 }}>
                    <div><strong>Previous rejection note</strong><span>{rejection}</span></div>
                    <em>revision</em>
                  </div>
                ) : null}

                {isReel ? (
                  <section className={styles.productionOverview} aria-label="Reel production status">
                    <div className={styles.overviewHeading}>
                      <div><strong>Reel production</strong><p>Prepare the script, generate media, and review before publishing.</p></div>
                      <span className={styles.overviewState}>{isRendering ? "Rendering" : renderError ? "Render blocked" : readiness.ready ? "Ready" : "Preparing"}</span>
                    </div>
                    <div className={styles.productionSteps} aria-label="Reel production stages">
                      <span className={hasPlan ? styles.stepComplete : styles.stepPending}>1. Storyboard</span>
                      <span className={renderStatus === "ready" && voiceVerified ? styles.stepComplete : isRendering ? styles.stepActive : styles.stepPending}>2. Render</span>
                      <span className={voiceReviewStatus === "approved" ? styles.stepComplete : styles.stepPending}>3. Audio review</span>
                      <span className={readiness.ready ? styles.stepComplete : styles.stepPending}>4. Approval</span>
                    </div>
                    {renderError ? (
                      <details className={styles.inlineAlert}>
                        <summary>Last render failed · View error details</summary>
                        <p>{renderError.includes("HTTP 402")
                          ? "Voice generation is currently unavailable. Reel narration is on hold. You can continue reviewing other content."
                          : renderError}</p>
                      </details>
                    ) : null}
                    {isRendering ? <div className={styles.progressControls}><p className={styles.progressMessage} role="status">Reel generation is {renderStatus}. You can check its progress here.</p><ReviewStatusRefresh /></div> : null}
                  </section>
                ) : null}
                <div className={styles.reviewLayout}>
                  <div className={styles.previewColumn}>
                    <div className={styles.previewHeading}><strong className={styles.previewTitle}>1. Review generated media</strong><span>Inspect the final image, every carousel slide, or play the Reel before approving.</span></div>
                    {imageAsset && signedUrls.get(imageAsset.id) ? (
                      <img src={signedUrls.get(imageAsset.id)} alt={post.title} className={styles.previewMedia} />
                    ) : null}
                    {completeCarouselSet && visibleCarouselAssets.length ? (
                      <CarouselMediaPreview title={post.title || "Fluxknight carousel"}
                        slides={visibleCarouselAssets.map((asset, index) => ({
                          id: asset.id, src: signedUrls.get(asset.id)!, label: `Slide ${index + 1}`,
                        }))} />
                    ) : null}
                    {isReel && voiceAssets.length ? (
                      <div style={{ display: "grid", gap: 12, marginTop: 16 }}>
                        <strong>Voice previews</strong>
                        {voiceAssets.map((asset, index) => signedUrls.get(asset.id) ? (
                          <div key={asset.id} style={{ display: "grid", gap: 5 }}>
                            <span>Scene {Number(asset.metadata?.scene_index ?? index) + 1} · George (built-in)</span>
                            <audio controls preload="none" src={signedUrls.get(asset.id)} style={{ width: "100%" }} />
                          </div>
                        ) : null)}
                      </div>
                    ) : null}
                    {videoAsset && signedUrls.get(videoAsset.id) ? (
                      <video controls preload="metadata" className={styles.video} src={signedUrls.get(videoAsset.id)} />
                    ) : null}
                    {!mediaPreviewReady && post.format !== "text" ? (
                      <div className={styles.previewMissing} role="status">
                        <strong>{["queued", "rendering"].includes(carouselRenderStatus) ? "Generating preview…" : "Final preview unavailable"}</strong>
                        <span>{["queued", "rendering"].includes(carouselRenderStatus) ? "Flux Social is preparing your slides. Approval will unlock when the complete preview is ready." : "The complete media is not accessible yet. Generate or restore the creative before approving."}</span>
                        <ReviewStatusRefresh />
                      </div>
                    ) : null}
                    {post.format === "text" ? <p>Text-only post. Review the copy and CTA before approving.</p> : null}
                    <div className={styles.previewCopy}>
                      <strong>Post caption</strong>
                      <p>{post.caption || "No caption provided"}</p>
                      {cta ? <p><strong>CTA:</strong> {cta}</p> : null}
                      <span>Platforms: {post.platforms.join(", ")}</span>
                    </div>
                  </div>
                  <div className={styles.editorColumn}>
                    <details className={styles.workflowSection}>
                      <summary><span><strong>Content & copy</strong><small>Title, hook, caption and CTA</small></span></summary>
                    <form action={updateSocialPostReviewAction} className={styles.editorForm}>
                      <input type="hidden" name="post_id" value={post.id} />
                      <label className={styles.field}><span>Title</span><input className={styles.input} style={inputStyle} name="title" defaultValue={post.title} /></label>
                      <label className={styles.field}><span>Hook</span><textarea className={styles.textarea} style={textareaStyle} name="hook" defaultValue={hook} /></label>
                      <label className={styles.field}><span>Caption</span><textarea className={`${styles.textarea} ${styles.caption}`} style={{ ...textareaStyle, minHeight: 180 }} name="caption" defaultValue={post.caption} /></label>
                      <label className={styles.field}><span>CTA</span><input className={styles.input} style={inputStyle} name="cta" defaultValue={cta} /></label>
                      <ReviewSubmitButton pendingLabel="Saving edits…" kind="primary">Save edits</ReviewSubmitButton>
                    </form>
                    </details>

                    <section className={styles.productionActions} aria-label="Generate media">
                      <div className={styles.sectionHeading}><strong>Next action</strong><span>{realty ? (post.format==="carousel"?"Inspect every carousel slide, then review its copy and sources. Media generation does not approve or publish this draft.":"Prepare the final graphic, then review its copy and sources. Media generation does not approve or publish this draft.") : "Flux Social generates new weekly carousels automatically. Regeneration is an optional manual override."}</span></div>
                      {post.format === "carousel" && ["queued", "rendering"].includes(carouselRenderStatus) ? (
                        <div className={styles.progressControls}>
                          <span role="status">Carousel slides are being generated automatically.</span>
                          <ReviewStatusRefresh />
                        </div>
                      ) : null}
                      {post.format === "carousel" && ["failed", "queue_failed"].includes(carouselRenderStatus) ? (
                        <div className={styles.inlineAlert}><p>Carousel generation needs attention: {carouselRenderError || "Please try again."}</p></div>
                      ) : null}
                    <div className={styles.generationActions}>
                      {post.format === "image" ? (
                        <MediaActionForm action={generateStaticGraphicAction}>
                          <input type="hidden" name="post_id" value={post.id} />
                          <ReviewSubmitButton kind="secondary" pendingLabel="Generating graphic…">Regenerate graphic</ReviewSubmitButton>
                        </MediaActionForm>
                      ) : null}
                      {post.format === "carousel" ? (
                        <MediaActionForm action={generateCarouselAction}>
                          <input type="hidden" name="post_id" value={post.id} />
                          <ReviewSubmitButton kind="secondary" disabled={["queued", "rendering"].includes(carouselRenderStatus)} pendingLabel="Generating carousel…">{carouselAssets.length ? "Regenerate carousel" : "Generate carousel manually"}</ReviewSubmitButton>
                        </MediaActionForm>
                      ) : null}
                      {["reel", "video"].includes(post.format) ? (
                        <>
                          <MediaActionForm action={generateReelPlanAction}>
                            <input type="hidden" name="post_id" value={post.id} />
                            <ReviewSubmitButton kind={hasPlan ? "secondary" : "primary"} pendingLabel="Generating storyboard…">{hasPlan ? "Regenerate storyboard" : "Generate storyboard"}</ReviewSubmitButton>
                          </MediaActionForm>
                          {hasPlan && isMusicOnlyPilotPost(post) && licensedTracks.some(asset=>asset.brand_id===post.brand_id) ? (
                            <MediaActionForm action={renderReelAction}>
                              <input type="hidden" name="post_id" value={post.id} />
                              <label>Music only · no voiceover or new captions
                                <select name="music_only_asset_id" required style={inputStyle} defaultValue="">
                                  <option value="">Choose a cleared Flux Studio track</option>
                                  {licensedTracks.filter(asset=>asset.brand_id===post.brand_id).map(asset=><option key={asset.id} value={asset.id}>{asset.storage_path.split("/").pop() || asset.id}</option>)}
                                </select>
                              </label>
                              <ReviewSubmitButton kind="secondary" disabled={isRendering} pendingLabel="Queueing music-only Reel…">Render with music only</ReviewSubmitButton>
                            </MediaActionForm>
                          ) : null}
                          {hasPlan ? (
                            <MediaActionForm action={renderReelAction}>
                              <input type="hidden" name="post_id" value={post.id} />
                              <ReviewSubmitButton kind="primary" disabled={isRendering} pendingLabel="Queueing Reel…">{renderStatus === "ready" ? "Render new Reel" : isRendering ? "Render in progress" : "Render Reel"}</ReviewSubmitButton>
                            </MediaActionForm>
                          ) : null}
                        </>
                      ) : null}
                    </div>

                    </section>

                    {isReel ? (
                      <details className={styles.workflowSection} open={Boolean(renderError)}>
                        <summary><span><strong>Voice & soundtrack</strong><small>George (built-in) · Captions off · {musicReady ? "Music ready" : "Music not selected"}</small></span></summary>
                      <form action={selectReelMusicAction} style={{ display: "grid", gap: 8, marginTop: 14 }}>
                        <input type="hidden" name="post_id" value={post.id} />
                        <label style={{ display: "grid", gap: 6 }}>
                          <strong>Background music (licensed tracks only)</strong>
                          <select name="music_asset_id" required style={inputStyle}
                            defaultValue={typeof post.metadata?.reel_music_asset_id === "string" ? post.metadata.reel_music_asset_id : ""}>
                            <option value="">Choose a licensed soundtrack</option>
                            {licensedTracks.filter((asset) => asset.brand_id === post.brand_id).map((asset) => (
                              <option key={asset.id} value={asset.id}>{asset.storage_path.split("/").pop() || asset.id}</option>
                            ))}
                          </select>
                        </label>
                        <ReviewSubmitButton pendingLabel="Saving soundtrack…">Save soundtrack</ReviewSubmitButton>
                        <Link href="/dashboard/social/assets">Upload background music or set a reusable brand default</Link>
                        <span>A track selected for this Reel overrides the brand default. A new render is required to change the sound.</span>
                      </form>
                      </details>
                    ) : null}
                    {isReel && hasPlan ? (
                      <div className={styles.audioReviewCompact}>
                        <strong>Reel narration review · George (built-in)</strong>
                        <span>{voiceVerified ? "Audio verified in rendered MP4" : "Narration not yet verified"} · Captions off · {musicReady ? "Licensed background music ready" : "Licensed music missing"}</span>

                        <span>Listen to the voice clips on the right, then approve this specific narration. Regeneration resets approval.</span>
                        {voiceReviewStatus === "approved" ? (
                          <span className="admin-status live">Narration approved</span>
                        ) : (
                          <form action={approveReelVoiceReviewAction}>
                            <input type="hidden" name="post_id" value={post.id} />
                            <ReviewSubmitButton kind="primary" pendingLabel="Approving audio…" disabled={!voiceVerified || !musicReady || !voiceAssets.length || post.status !== "review"}>Approve narration and music</ReviewSubmitButton>
                          </form>
                        )}
                      </div>
                    ) : null}

                    <section className={styles.reviewActions} aria-label="Final approval">
                      <div className={styles.sectionHeading}><strong>2. Final decision</strong><span>{automatic ? "Approval requires the complete media preview. Approved Instagram posts are automatically scheduled within a few minutes for the next free 6 p.m. WAT slot." : "Approval is available only after the complete media preview is ready. Scheduling is a separate step."}</span></div>
                      {post.status === "review" ? (
                        <form action={approveSocialPostReviewAction}>
                          <input type="hidden" name="post_id" value={post.id} />
                          <ReviewSubmitButton kind="primary" disabled={!approvalReady} pendingLabel="Approving post…">Approve post</ReviewSubmitButton>
                          {!approvalReady ? <p style={{ marginTop: 6 }}>{readiness.reason || "The complete media preview is not available. Approval is disabled."}</p> : null}
                        </form>
                      ) : <span className="admin-status">{post.status === "approved" ? "Approved" : "Draft — revise before resubmitting"}</span>}

                      {post.status === "draft" ? <form action={transitionSocialPostAction}>
                        <input type="hidden" name="post_id" value={post.id} />
                        <input type="hidden" name="next_status" value="review" />
                        <ReviewSubmitButton kind="primary">Send revised draft to review</ReviewSubmitButton>
                      </form> : null}
                      <form action={rejectSocialPostReviewAction} className={styles.rejectForm}>
                        <input type="hidden" name="post_id" value={post.id} />
                        <textarea style={{ ...textareaStyle, minHeight: 76 }} name="reason" placeholder="What should change before approval?" required />
                        <ReviewSubmitButton kind="danger" className={styles.rejectButton} pendingLabel="Returning to draft…">Return to draft</ReviewSubmitButton>
                      </form>
                    </section>
                  </div>
                </div>
              </article>
            );
          })}
          {!posts.length ? (
            <div className="admin-list-row"><div><strong>Review queue is empty</strong><span>{weeklyPosts.length ? "No posts await review. Scheduled and published posts are listed in the publishing calendar." : "Prepare this week’s batch or select another week."}</span></div><em>clear</em></div>
          ) : null}
        </div>
      </section>
    </main>
  );
}
