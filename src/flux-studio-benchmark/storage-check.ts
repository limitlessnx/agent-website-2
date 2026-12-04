import { logger, task } from "@trigger.dev/sdk";
import { randomFillSync } from "node:crypto";
import { mkdtemp, open, rm, statfs } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

// Synthetic temporary data only. A bounded sample does not establish the
// worker's maximum quota or validate a complete production render.
export async function runStorageCheck() {
  const directory = await mkdtemp(path.join(tmpdir(), "flux-studio-storage-check-"));
  const filePath = path.join(directory, "scratch.bin");
  const targetBytes = 512 * 1024 * 1024;
  const minimumFreeBytes = 2 * 1024 * 1024 * 1024;
  const buffer = Buffer.allocUnsafe(4 * 1024 * 1024);
  let writtenBytes = 0;
  const started = performance.now();
  try {
    const before = await statfs(directory);
    const freeBefore = before.bavail * before.bsize;
    if (freeBefore < minimumFreeBytes + targetBytes) throw new Error("Insufficient reported headroom for safe storage sample");
    const file = await open(filePath, "wx+");
    try {
      let first = Buffer.alloc(0), last = Buffer.alloc(0);
      while (writtenBytes < targetBytes) {
        if (performance.now() - started > 75_000) throw new Error(`Storage sample timed out after ${writtenBytes} bytes`);
        const free = await statfs(directory);
        if (free.bavail * free.bsize < minimumFreeBytes) throw new Error(`Storage headroom reached after ${writtenBytes} bytes`);
        randomFillSync(buffer);
        if (writtenBytes === 0) first = Buffer.from(buffer.subarray(0, 4096));
        last = Buffer.from(buffer.subarray(buffer.length - 4096));
        let offset = 0;
        while (offset < buffer.length) {
          const result = await file.write(buffer, offset, buffer.length - offset, writtenBytes + offset);
          if (result.bytesWritten <= 0) throw new Error("Storage write made no progress");
          offset += result.bytesWritten;
        }
        writtenBytes += buffer.length;
      }
      await file.sync();
      const checkFirst = Buffer.alloc(4096), checkLast = Buffer.alloc(4096);
      const a = await file.read(checkFirst, 0, 4096, 0);
      const b = await file.read(checkLast, 0, 4096, writtenBytes - 4096);
      if (a.bytesRead !== 4096 || b.bytesRead !== 4096 || !first.equals(checkFirst) || !last.equals(checkLast)) throw new Error("Storage sample verification failed");
      const after = await statfs(directory);
      const report = { kind: "synthetic-storage-sample", production: false, writtenBytes, elapsedSeconds: (performance.now() - started) / 1000, freeBytesBefore: freeBefore, freeBytesAfter: after.bavail * after.bsize, verification: "fsync and first/last 4096 bytes", note: "A small write sample, not a quota or production benchmark; statfs may describe shared backing storage." };
      logger.info("Flux Studio storage sample passed", report);
      return report;
    } finally { await file.close(); }
  } finally {
    // This unique directory contains only this task's disposable synthetic data.
    await rm(directory, { recursive: true, force: true });
  }
}

export const fluxStudioStorageCheck = task({
  id: "flux-studio-storage-check",
  machine: "medium-1x",
  queue: { concurrencyLimit: 1 },
  retry: { maxAttempts: 1 },
  maxDuration: 120,
  run: runStorageCheck,
});
