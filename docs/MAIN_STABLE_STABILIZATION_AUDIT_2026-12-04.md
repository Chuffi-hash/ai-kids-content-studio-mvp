# Main-stable AI Media Studio Stabilization Audit

**Audit date:** 2026-12-04  
**Audited branch:** `main-stable`  
**Audited commit:** `156d2acfbe36bc520a32f5775631a4bd34e5a9ad`  
**Work branch:** `feat/main-stable-ai-media-studio-stabilization-2026-12-04`

## Executive result

The current `main-stable` branch is not yet a fully verified production baseline. Important product modules are present, and the latest commit has passing targeted GitHub Actions workflows, but several end-to-end capabilities are incomplete or are only exposed at the backend/service layer.

This is a source and CI audit, not a claim that every UI interaction was manually reproduced. Browser-level verification of the signed-in Google Flow session, real exported MP4 playback, lip-sync appearance, timeline layout, and mobile/responsive UI still needs a real application environment.

## Verified repository facts

- `main-stable` currently points to `156d2acfbe36bc520a32f5775631a4bd34e5a9ad`, a merge of PR #19.
- PR #19's source is already included in `main-stable`; PR #21 points to the same source commit and must not be integrated twice.
- Relative to `main-stable`, `integration/all-production-features-2026-12-03` is 91 commits ahead and 1 behind.
- PRs #20, #21 and #22 are now **closed as merged into the integration branch**, not into `main-stable`. Their changes are present in the integration candidate and still need to be reconciled/validated before they reach `main-stable`.
- PR #20 (character animation) contributes changes across 34 files, including the vector animation engine, parser/character resolution, Google Flow browser and prompts, frontend character controls, and Remotion animation evaluation.
- PR #21 shares the same source head as merged PR #19, so avoid integrating that source twice.
- PR #22's remaining compare delta against the current `main-stable` head is limited to `Timeline.tsx`, `editor.css`, and `editorLayoutAndUi.test.ts`; inspect and retain the useful layout/test changes without copying duplicate functionality.
- The latest `main-stable` commit has two completed successful push workflows:
  - Google Flow Worker & Integration Checks: backend checks, worker tests, frontend build, and Remotion checks all succeeded.
  - Dialogue and lip-sync regression: succeeded.
- The commit status endpoint reports `pending` with zero status contexts, and the branch is not protected. Treat the passing workflow runs as evidence for those specific checks only; there is no enforced required-check gate.
- Existing package scripts include backend unit/Remotion test suites, frontend build and tests, worker tests, and a story-to-MP4 export test.

## Existing capabilities found in source

These are implemented to some degree; they still need end-to-end acceptance tests.

- AI Director prompt-to-story/background/audio/export backend pipeline and lifecycle tests.
- Remotion Player preview mode and a read-only preview-manifest endpoint.
- Five video templates and four subtitle presentation themes.
- Karaoke-style word highlighting in Remotion composition.
- Multi-aspect-ratio export endpoint and frontend service helper.
- Export-job cancellation endpoint and backend cancellation logic.
- Google Flow credential persistence, browser profile configuration, worker proxy routes, and profile reset support.
- Scene, dialogue, narration, soundtrack, branding and timeline controls in the editor.

## Priority 0 — Production blockers / reliability

### P0.1 — Make AI Director jobs durable

Evidence: `backend/src/routes/content.ts` stores `directorJobs`, `directorIdempotencyMap`, and abort controllers in process-local Maps.

Required:
- Persist Director jobs, stage/progress, storyId, exportJobId, idempotency key, errors, and final download URL in the database or durable job store.
- Make status polling recover after backend restart.
- Reconcile interrupted jobs on restart; do not leave them permanently queued or silently lose them.
- Make idempotency durable across restarts and concurrent server instances.
- Keep terminal states immutable and cancellation race-safe.
- Add integration tests for restart recovery, duplicate idempotency keys, cancellation at each stage, and late completion.

### P0.2 — Validate generated assets/audio before export

Evidence: AI Director currently catches some background and audio generation errors as warnings and proceeds through the pipeline.

Required:
- Record per-scene background, narration and dialogue generation outcomes.
- Before export, validate every required scene asset and each expected speech segment.
- Make partial output an explicit user decision; do not silently report a complete video if required content is missing.
- Surface recoverable failures with a retry action for the affected scene/voice.
- Add tests for failed image generation, failed narration, failed dialogue, missing files and retry.

### P0.3 — Character identity, walking and direction

Evidence: `feat/production-character-animation` contains unmerged work across the vector animation engine, parser, Google Flow prompts/worker, frontend renderer/inspectors, and Remotion evaluator.

Required:
- Review and selectively integrate PR #20's changes into this branch; do not merge by taking one side of conflicting files.
- Verify front/back/left/right facing, natural gait, foot contact, limb articulation, turn transitions and persistent character proportions.
- Ensure browser preview and Remotion export use the same animation semantics and timing.
- Test raster and vector characters, including character image generation through the correct Google Flow character workflow.
- Test generated images are imported, downloaded, and associated with the intended character asset—not the background scene.

### P0.4 — Dialogue attribution and scene timing

Required:
- Run the real script-to-story-to-editor path with narrator, multiple named characters, aliases, Hindi dialogue and mixed narration/dialogue.
- Verify speaker attribution survives script parsing, scene persistence, TTS generation, timeline rendering and Remotion manifest creation.
- Ensure dialogue clips stay within the correct scene and scene duration expands/ripples safely when regenerated audio is longer.
- Add integration assertions for no unintended narrator reassignment, no speech truncation, and no audio overlap unless explicitly allowed.

### P0.5 — Timeline track geometry

Required:
- Reproduce the reported soundtrack/branding overlap using the supplied editor recording.
- Verify soundtrack, narration, dialogue, visuals, overlays and branding use independent, stable vertical rows at all supported widths and zoom levels.
- Add DOM/layout regression tests for row bounds and overlap detection, not only helper-function unit tests.
- Verify drag, resize, zoom, scroll, selected-track state and branding modal interaction after layout changes.

## Priority 1 — Remaining product features from the AI Media Studio roadmap

### P1.1 — Put the end-to-end AI Director in the existing UI

Evidence: the backend endpoint and `startAIDirector`/`pollAIDirector` service helpers exist. The current story-creation page uses the draft-story flow, while the story editor's Auto-Direct handler directs camera/framing for existing scenes.

Required:
- Add a clear "Create with AI Director" entry in the existing story creation workflow.
- Collect topic, audience/age, duration, language, format, resolution, scene count, style, template, subtitle theme, and optional character selection.
- Start the durable AI Director job and show real stage/progress from the server.
- Support cancel, retry, open generated editable story, and download finished MP4.
- Make clear that the resulting story remains editable; do not create a parallel editor.

### P1.2 — Finish Video Variations UX

Evidence: `POST /api/production/story/:storyId/export-variations` and a frontend service helper exist, but the current Export modal exposes a single format/export at a time.

Required:
- Add batch selection for 16:9, 9:16, 1:1 and 4:5.
- Show each variation's independent queue/render/failure/download state.
- Add safe-area validation for captions, characters, overlays and channel branding in every aspect ratio.
- Avoid regenerating or overwriting the source story's timeline.
- Add short/long recuts and Hindi/English audio regeneration as later sub-features only after the batch aspect-ratio workflow is reliable.

### P1.3 — Production-grade animated subtitles

Evidence: Remotion supports subtitle themes and word highlighting, but `remotion/README.md`, `ExportModal.tsx`, and `remotion-manifest.adapter.ts` explicitly describe proportional word timing as an estimate when provider timestamps are absent. Rhubarb produces time-coded mouth cues, not word-level forced alignment; the fallback WAV-energy aligner is approximate.

Required:
- Integrate a real Hindi and English word-level forced aligner (or a provider that supplies trusted word timestamps).
- Keep word timestamps separate from mouth visemes; do not treat energy-based visemes as word alignment.
- Preserve timing metadata through database, editor, manifest, preview and export.
- Show a visible "estimated timing" warning when fallback timing is used.
- Add Hindi Devanagari and English timestamp accuracy tests, including punctuation and mixed-language lines.

### P1.4 — Make export cancellation available in the UI

Evidence: backend cancellation route and service methods exist; the current Export modal polls progress and offers close/background behaviour but does not expose a cancel-render action.

Required:
- Add a clearly labelled Cancel Render action while a job is queued/processing.
- Confirm cancellation and display the actual terminal state from the server.
- Disable cancellation after terminal completion.
- Remove partial output and temporary files safely.
- Test cancel while queued, rendering, mastering, copying and just before completion.

### P1.5 — Remotion Player and export parity

Evidence: Remotion Player and a preview endpoint exist. The Remotion README says pixel-diff preview tests are not implemented.

Required:
- Compare the same story/timecode in editor scene preview, Remotion Player and final MP4.
- Add deterministic frame-snapshot tests for 16:9 and 9:16, including backgrounds, character direction, dialogue/lip-sync, subtitles, overlays, logo and soundtrack timing.
- Verify scrubbing and paused frames are deterministic.
- Add browser-level tests for loading/error/retry states and theme-aware presentation.

### P1.6 — Scene transitions and clip playback

Evidence: current composition source contains scene fade and shot-level fade/cut handling, while the Remotion README still states that scene transitions are hard cuts. The README also documents that pre-rendered video clips are muted and are not looped when shorter than the scene duration.

Required:
- Reconcile documentation with the actual transition implementation.
- Define supported transitions, duration, overlap rules and fallback behaviour.
- Verify scene-level and shot-level transitions in preview and export.
- Define whether source video audio is intentionally muted; expose audio handling if supported.
- Support deterministic loop/freeze/trim behaviour for short source video clips.
- Add transition and clip-duration edge-case tests.

### P1.7 — Resolve renderer default mismatch

Evidence: `ExportModal.tsx` initializes the renderer to Remotion, while `remotion/README.md` says FFmpeg remains the default and Remotion is optional/experimental.

Required:
- Choose the intended product default based on current deployment support.
- Make Export modal, persisted production config, backend defaults and documentation agree.
- If Remotion is unavailable, show an actionable error or explicit fallback choice. Never silently claim a Remotion render occurred when FFmpeg actually ran.

## Priority 2 — Hardening

- Benchmark PNG frame generation, disk usage, cleanup and 36,000-frame/30-minute limits on representative 1080p stories.
- Verify render queue restart recovery and that orphaned Chromium/FFmpeg processes are terminated.
- Verify local Google Flow browser profile persistence and re-authentication in a real signed-in session; automated worker tests are not proof that a user's Google account session remains valid.
- Keep frontend/backend character-rig contracts synchronized and add parity tests to prevent duplicated rig definitions from drifting.
- Verify autosave race handling, page refresh restoration, undo/redo and database persistence under slow network responses.
- Add branch protection/required-check rules for the eventual production branch; the current branch has no protection or required status checks.

## CI and acceptance gate

Run on this work branch and require green results before creating a final PR:
1. Backend typecheck/build.
2. Backend unit and integration suites, including story parsing, director lifecycle, timeline, dialogue/lip-sync, Google Flow, export cancellation, and all export formats.
3. Frontend production build and UI/timeline tests.
4. Remotion typecheck, tests and real render tests.
5. Flow worker tests.
6. Real MP4 probe validation: codec, dimensions, FPS, duration, audio stream, file size and sampled frames.
7. Browser-level editor smoke test: open story → create/reuse character → generate/import background → assign character dialogue → generate narration/dialogue → animate walk/turn → preview → save/reload → export → verify downloaded MP4.

## Do not mark as fixed until

- The actual code is changed.
- Relevant automated tests pass.
- At least one end-to-end real MP4 is inspected and played.
- Preview and export are visually compared at matching timestamps.
- Failures and unavailable external services are recorded honestly.

