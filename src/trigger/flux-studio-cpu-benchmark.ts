import { logger, task } from "@trigger.dev/sdk";
import { execFile } from "node:child_process";
import { mkdtemp, rm, stat, statfs } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

/** A bounded codec measurement. This does not generate a production or approve a release. */
export async function runCpuBenchmark() {
    const directory = await mkdtemp(path.join(tmpdir(), "flux-studio-benchmark-"));
    const output = path.join(directory, "codec-smoke.mp4");
    const started = performance.now();
    try {
      const fs = await statfs(directory);
      logger.info("Starting synthetic codec encode", { freeScratchBytes: fs.bavail * fs.bsize, workerRssBytes: process.memoryUsage.rss(), encoderThreads: 1 });
      // Synthetic input only: a repeatable codec baseline, not approved artwork or music.
      await execFileAsync("ffmpeg", ["-nostdin", "-v", "error", "-n", "-filter_threads", "1", "-f", "lavfi", "-i", "testsrc2=size=1920x1080:rate=24:duration=10", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=10", "-c:v", "libx264", "-threads", "1", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-ac", "2", "-t", "10", output], { timeout: 150_000, maxBuffer: 1024 * 1024 });
      const encodedSeconds = (performance.now() - started) / 1000;
      const bytes = (await stat(output)).size;
      logger.info("Synthetic encode finished; probing output", { encodedSeconds, outputBytes: bytes });
      const probe = await execFileAsync("ffprobe", ["-v", "error", "-show_streams", "-show_format", "-of", "json", output], { timeout: 10_000, maxBuffer: 1024 * 1024 });
      const info = JSON.parse(probe.stdout) as { streams: Array<{ codec_type: string; codec_name: string; width?: number; height?: number }> };
      const video = info.streams.find((stream) => stream.codec_type === "video");
      const audio = info.streams.find((stream) => stream.codec_type === "audio");
      if (video?.codec_name !== "h264" || video.width !== 1920 || video.height !== 1080 || audio?.codec_name !== "aac") throw new Error("Codec verification failed");
      const report = { kind: "synthetic-codec-baseline", production: false, publish: false, durationSeconds: 10, elapsedSeconds: encodedSeconds, outputBytes: bytes, freeScratchBytesBefore: fs.bavail * fs.bsize, workerRssBytes: process.memoryUsage.rss(), note: "Node RSS excludes FFmpeg; output size and speed are not estimates for cinematic content." };
      logger.info("Flux Studio CPU codec benchmark completed", report);
      return report;
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
}

export const fluxStudioCpuBenchmark = task({
  id: "flux-studio-cpu-benchmark",
  queue: { concurrencyLimit: 1 },
  retry: { maxAttempts: 1 },
  maxDuration: 180,
  run: runCpuBenchmark,
});
