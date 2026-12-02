import { defineConfig } from "@trigger.dev/sdk";

// This configuration contains only the Flux Studio benchmark. Never point it
// at the shared Fluxknight project: a production deployment replaces the task
// image for the selected project.
const project = process.env.FLUX_STUDIO_TRIGGER_PROJECT_REF ?? "";
if (!/^proj_[a-z0-9]+$/.test(project) || project === "proj_ckweruqrgwndssqpjdvg") {
  throw new Error("A separate Flux Studio Trigger.dev project reference is required");
}

export default defineConfig({
  project,
  runtime: "node-24",
  dirs: ["./src/flux-studio-benchmark"],
  maxDuration: 180,
  build: {
    extensions: [{
      name: "flux-studio-benchmark-ffmpeg",
      onBuildComplete(context: { target: "dev" | "deploy" | "unmanaged"; addLayer: (layer: { id: string; image: { instructions: string[] } }) => void }) {
        if (context.target !== "dev") context.addLayer({ id: "flux-studio-ffmpeg", image: { instructions: ["RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*"] } });
      },
    }],
  },
});
