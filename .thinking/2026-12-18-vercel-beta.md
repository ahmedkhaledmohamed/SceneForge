## Problem Framing

The invitation-only browser beta needs to keep accounts, creative context and footage available when a hosting instance shuts down. The existing static site cannot run the Studio API.

## Approach

The beta uses a separate Vercel project with Neon for the workspace index, account database and small files, plus private Blob storage for media. Studio restores a disposable local copy so existing project tools and FFmpeg can use the same file formats.

## Key Decisions

Serialize changes across instances, cap the working set at 256 MiB and finish free jobs before acknowledging requests. Split large browser uploads into authenticated parts and pass the reconstructed form through Studio’s existing file checks.

## Outcome

A packaged local run against isolated cloud fixtures verified concurrent invitation redemption, saved and locked context, free generation, multipart uploads and clip recovery after restarts, ordered clip downloads, storage rollback and revocation. The Linux image still needs CI verification and no deployment has been made.
