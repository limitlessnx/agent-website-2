import { defineConfig } from "@trigger.dev/sdk";

// Preview environment only: this image intentionally does not contain the other
// Fluxknight tasks and must never be deployed to production or staging.
export default defineConfig({
  project: "proj_ckweruqrgwndssqpjdvg",
  runtime: "node-24",
  dirs: ["./src/flux-studio-benchmark"],
  maxDuration: 180,
  build: {
    extensions: [{
      name: "flux-studio-codec-benchmark-dependencies",
      onBuildComplete(context: { target: "dev" | "deploy" | "unmanaged"; addLayer: (layer: { id: string; image: { instructions: string[] } }) => void }) {
        if (context.target !== "dev") context.addLayer({ id: "flux-studio-ffmpeg", image: { instructions: ["RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*"] } });
      },
    }],
  },
});
