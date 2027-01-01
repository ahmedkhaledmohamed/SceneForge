# Amesroom Studio

[![CI](https://github.com/ahmedkhaledmohamed/SceneForge/actions/workflows/ci.yml/badge.svg)](https://github.com/ahmedkhaledmohamed/SceneForge/actions/workflows/ci.yml)

Generate images and video clips with recurring subjects, compare takes and download the clips in order for your editor. Use a personal project for a single idea, or keep a client’s visual references and direction together in a profile.

[Open the invite-only beta](https://amesroom-studio.vercel.app/app) · [Explore the read-only demo](https://amesroom-studio.vercel.app/demo) · [Getting started](https://amesroom-studio.vercel.app/landing/getting-started.html) · [Features](https://amesroom-studio.vercel.app/landing/features.html) · [Generation costs](https://amesroom-studio.vercel.app/landing/pricing.html)

![Amesroom Studio showing three shots from the Low Tide sample with an imported frame selected](site/images/screenshot.png)

## From a frame to a sequence

1. Open **Quick Generate** in a profile to try an idea, or start a **New project** for a series of shots.
2. Describe a shot and choose an image model or import a frame. Save a recurring subject or style to **Visual memory** and pin the views you want each shot to use.
3. Compare takes. Select a frame and choose **Animate** to set the movement, video model and length. Check which images and instructions will be sent.
4. Review the estimate before confirming paid work. After an interruption, check **History** and the generation queue before submitting another request.
5. Keep the clips you want and add them to **Sequence**. Download the numbered sequence clips for CapCut or another editor, or render a single video with your edits. Imported footage is normalized into an editing copy; retain camera masters separately.

A shot describes a moment. An angle changes how you frame it. Each image or clip is a take. Existing project files and API routes still use `scene` for a shot.

## Manual production or an optional starter

Use **New project** in a client profile to bring your own brief or script and build shots individually (uncheck the first-shot option if you want a blank shot list). For a quicker outline, **From template → Advertising starters** offers three editable shot lists for product, local business and service ads. Replace the suggested brief with your script; no model call is triggered by creating a project. Both paths open the same Studio.

For a first/last-frame workflow, generate or import opening and closing stills, select the opening frame and choose **Animate**. In Video, select an ending frame when the chosen model supports it; review the source previews, motion, model, duration and estimate. Compare or iterate takes, keep the clips you like and download the sequence clips for CapCut. Keep exact text, factual offer and final branding under your control, not in generated imagery. The selected model may not reproduce the frames exactly.

## Models and costs

The private beta allows selected OpenRouter image and video models. Paid text generation is off. The active model picker shows supported inputs, availability and current estimates. Check the shared balance and any project or profile limits before generating. A request can remain reserved until the provider confirms the cost.

Self-hosted installations can configure providers including OpenRouter, Together AI and an optional [RunPod worker](runpod-worker/README.md). Provider rates and GPU costs depend on your configuration. Free layout and camera previews use local effects. The Low Tide film on the landing page is an original rendered sample.

The [future generation economics plan](FUTURE_ECONOMICS.md) compares hosted models, rented GPUs and local rendering, with cost scenarios and proposed trials.

## Run locally

Use Python 3.12 or later, Node.js 22 with npm, FFmpeg and ffprobe. Build the web app before starting the server so the landing pages and studio are both available.

```bash
python3 -m venv .venv
source .venv/bin/activate
(cd frontend && npm ci && npm run build)
python -m pip install -e ".[dev]"
sceneforge studio --no-open
```

Open [the local studio](http://127.0.0.1:8000/app). A fresh local installation has its own accounts and does not connect to the private beta. You can try the free previews before entering any provider credentials.

The repository, Python package, `sceneforge` command, `SCENEFORGE_*` environment variables and default `~/SceneForge` folder keep their original names for compatibility. Leave existing data in place. Run `sceneforge --help` for CLI commands.

### Docker

For a persistent installation, generate a separate key once with `openssl rand -hex 32`. Store it as a private secret and export it as `SCENEFORGE_CREDENTIAL_KEY`. Retain the same key for restarts and restores.

```bash
docker build -t sceneforge .
docker run -p 127.0.0.1:8000:8000 -v sceneforge-data:/data \
  -e SCENEFORGE_CREDENTIAL_KEY sceneforge
```

### Mac preview

On macOS 15 or later with the Swift 6 toolchain, run `bash Mac/build.sh` and open `build/Amesroom Studio.app`. This local preview can browse a project folder containing `project.json`. Generation needs a connection to a local studio session. Use the browser for shared beta projects.

## Development

The [architecture diagram](https://amesroom-studio.vercel.app/landing/architecture.html) follows an example clip through the application. The React client lives in `frontend/`, the public pages in `site/` and the FastAPI server in `src/sceneforge/server/`. The Vite build packages the client and the public pages together. Keep the server on port 8000 when running the development client.

```bash
python -m pytest -q
(cd frontend && npm test && npm run build)
(cd frontend && npm run dev)
```
