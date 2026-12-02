# c0c-render-worker

Standalone renderer for the advertisement render queue. It claims a queued job from the shared MongoDB, captures the composition with Chromium, encodes with ffmpeg, verifies the upload on Cloudinary and marks the job complete.

It contains no pricing, plan tables, prompts or AI-provider code.

Commands: `pnpm build`, `pnpm test`.
