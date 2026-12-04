# AI Media Studio: Editor Audit

**Date:** 2026-12-04
**Branch audited:** `feat/ai-director-subtitles-ui-2026-12-04` (HEAD `18bba0e`, with uncommitted UI work on the Asset Library and Stories pages). This is **not** `ai_media_studio`; the branch was not switched, to keep the uncommitted work safe.
**Scope:** the main story editor (`/stories/:storyId`), meaning save/undo, scene operations, timeline, audio preview and the export hand-off. Other modules (Google Flow automation, Character Studio, Background Studio, real AI providers, full MP4 render) were **not** audited in this pass.

## A. Summary

> **Update:** BUG-1 to BUG-12, PERF-2 and the AI Director cancel bug are fixed and verified; see section G. PERF-1 and the unverified areas in section F remain.

**Status at audit time: not production ready.** The editor builds and most automated tests pass. But two confirmed data-integrity bugs mean edits are silently lost or corrupted (split/merge/regenerate racing the autosave, and undo of server-side operations). Scene video generation from the editor is broken for every request.

### How findings were verified

| Label | Meaning |
|---|---|
| **Reproduced** | Executed against the running backend (`localhost:5001`) using a throwaway story `AUDIT-TEST…`, deleted afterwards |
| **Confirmed (code + check)** | Logic traced end to end and the faulty expression evaluated directly |
| **Code-level** | Read from source, not executed |

## B. Automated checks

| Check | Result |
|---|---|
| Frontend `tsc -b` | Pass |
| Frontend `vite build` | Pass (chunk-size warning only) |
| Frontend tests (`npm test`) | 42 / 43 pass. One fails: `editorLayoutAndUi.test.ts:714` (see BUG-10) |
| Backend `tsc --noEmit` | Pass |
| `prisma validate` | Pass |
| Backend `npm run test:unit` | 364 / 369 pass, 5 fail (see section E) |
| Remotion tests, real Playwright UI runs, MP4 renders | **Not run** in this pass |

## C. Critical bugs (P0 / P1)

### BUG-1 (P0): Split, merge, regenerate and restore-version are overwritten by a pending autosave
- **Where:** `frontend/src/pages/StoryDetailPage.tsx` lines 898–929 (`handleSplitScene`, `handleMergeScenes`, `handleRegenerateScene`), 2256 (`handleRestoreVersion`), 2237 and 2249 (`loadStoryData` after generation).
- **Status:** **Reproduced.**
- **Steps:** edit anything (title, a dialogue line), then within 800 ms click Split or Merge, or run Regenerate or Restore version.
- **Expected:** the server operation wins and the timeline shows the new layout.
- **Actual:** these handlers call the server, then `loadStoryData()`, but never cancel the pending debounced save. The 800 ms timer then fires `PUT /scenes/timeline` with the **pre-operation** scene list. Reproduced result after a split at 5 s:
  ```
  server after split     : 1#1:0-5000 | new#2:5000-12000 | 3#4:24000-36000
  server after stale save: 1#1:0-12000 | new#2:5000-12000 | 3#3:24000-36000   ← scene 1 overlaps the split half
  ```
  On reload, `recalculateContiguousTimeline` packs these end to end, so the duplicated 7 s of content becomes part of the story. The same race reverts restored versions and regenerated narration or prompts, because the batch save writes `narration`, `visualPrompt`, `imageUrl`, `audioUrl` and `animationData`.
- **Root cause:** `loadStoryData` doesn't clear `pendingSaveDataRef` or `autosaveTimeoutRef`. Only the voice handlers call `flushPendingSave()` first.
- **Fix:** call `await flushPendingSave()` before every server-side structural operation (as `handleGenerateVoice` already does). Also clear `pendingSaveDataRef` and the timer inside `loadStoryData`.
- **Regression test:** with a pending debounced save, split a scene, advance timers by 1 s, and assert that no `PUT /scenes/timeline` carries the pre-split list.

### BUG-2 (P1): Undo or redo of server-side operations is not persisted
- **Where:** `StoryDetailPage.tsx` lines 559–627 (`handleUndo` / `handleRedo`), with snapshots pushed by add, duplicate, delete, bulk delete, split, merge and restore-version.
- **Status:** **Reproduced** (delete case).
- **Actual:** undo restores the snapshot locally and autosaves it. Scene delete is a soft delete, so the batch save of the restored scene returns **200**, but the server keeps the scene deleted (scene count stayed 2). The "undone" scene vanishes on reload. In the same way, undoing Add, Duplicate or Split leaves the extra scene on the server, and it reappears on reload.
- **Note:** an earlier hypothesis that this locks autosave with a 500 error was **disproved** by the reproduction: the existence check in `batchUpdateSceneTimelines` doesn't filter soft-deleted rows.
- **Secondary defect:** `batchUpdateSceneTimelines` (`backend/src/services/database/database.service.ts:437`) will write timings into soft-deleted scenes.
- **Fix:** either exclude server-side operations from local undo (and show "can't undo") or implement real inverse operations (restore soft-deleted scene, delete created scene). Filter `deletedAt: null` in the batch update's existence check.

### BUG-3 (P1): "Generate video" (Ken Burns) from the editor always fails
- **Where:** `backend/src/routes/production.ts:226` and `backend/src/services/production/video-generation/providers/ffmpeg-video.provider.ts:27`.
- **Status:** **Confirmed (code + check)**. Both regexes were evaluated from source; the backend test `video-generation.test.ts` also fails on it.
- **Root cause:** the regex literals are double-escaped (`\\d{2,5}\\s*`), so they match a literal backslash. The editor sends no resolution, so the route defaults to `${width}x${height}` (for example `1920x1080`) and its own validator rejects it with **400**. The provider would also reject its default `1280x720`.
  ```
  1920x1080  route accepts: false | provider parses: false
  ```
- **Fix:** use `\d` / `\s` in both literals. The existing `video-generation.test.ts` then covers it.

### BUG-4 (P1): Script parser regexes are double-escaped
- **Where:** `backend/src/services/story-generation/parser/intelligent-script-parser.ts:1014` and `:1209`.
- **Status:** **Code-level** (the regex is wrong; the user-visible impact was not executed).
- **Effect:** bullet markers (`- Ramu`) are not stripped from `characters_present`. Action blocks are never split into sentences (`/(?<=[.!?।])\\s+|\\n+/` only matches a literal `\s` or `\n`), so a multi-actor action paragraph is parsed as one sentence, and actions for later characters can be missed.
- **Fix:** single-escape both literals and add parser tests with bulleted cast lists and multi-sentence action blocks.

### BUG-5 (P1): Changes made in the last 800 ms are lost on navigation
- **Where:** `StoryDetailPage.tsx` autosave (lines 356–410). There is no unmount, `beforeunload` or `pagehide` flush.
- **Status:** **Code-level.**
- **Actual:** after an edit, clicking "← Stories" or closing the tab within the debounce window drops the change.
- **Fix:** flush the pending save on unmount (`keepalive: true` fetch) and on `pagehide`, and warn on `beforeunload` while the status is `saving` or `error`.

## D. Medium and low issues (P2 / P3)

| ID | Priority | Issue | Where | Status |
|---|---|---|---|---|
| BUG-6 | P2 | **Ripple off doesn't survive reload.** A non-ripple resize leaves later scenes unshifted (overlap or gap); reload repacks everything contiguously, so the edited timeline differs from the reloaded one | `StoryDetailPage.tsx:961-986`, `timingEngine.ts:153` | Code-level |
| BUG-7 | P2 | **1:1 and 4:5 formats don't persist.** Format chips only call `setPreviewFormat`. On load, only `portrait_9_16` / `landscape_16_9` are mapped, and the Export modal maps everything that isn't portrait to 16:9, though the backend supports `1:1` and `4:5` | `StoryDetailPage.tsx:250-254, 2561`; `ExportModal.tsx:188`; `StoryDetailsModal.tsx:210` | Code-level |
| BUG-8 | P2 | **Narration start differs between timeline, preview audio and export.** The timeline draws narration from scene offset 0; editor audio uses `speechSchedule.narrationStartMs ?? 250`; the timing engine uses `animationData.narrationStartMs`; export uses `scene.narrationStartMs ?? INITIAL_PAUSE_MS`. Dialogue clips are drawn at `dlg.startMs`, while audio plays at the `speechSchedule` item start | `Timeline.tsx:399-430`, `editorAudioManager.ts:121-150`, `timingEngine.ts:58`, `remotion-manifest.adapter.ts:843-856` | Code-level |
| BUG-9 | P2 | **Editor and export minimums and limits disagree.** The editor's minimum scene is 1.5 s and export's is 2.0 s (scenes between them drift). Export rejects scenes over 120 s, and the editor never warns | `timingEngine.ts:4`, `remotion-manifest.adapter.ts:1122`, `video-export-timeline.ts:37` | Code-level |
| PERF-1 | P2 | **Whole editor re-renders on every animation frame while playing.** `setCurrentTimeMs` runs per frame, re-rendering `StoryDetailPage` (2.8k lines) plus `Timeline` (2.5k), `PropertiesInspector` (4.9k), `LeftAssetPanel` and `TopToolbar`; none is memoised and props are inline closures. `syncPlayback` rebuilds the full clip schedule every frame | `StoryDetailPage.tsx:473-507`, `editorAudioManager.ts:42` | Code-level, **not measured** |
| PERF-2 | P3 | Production config fetched twice on every editor load | `StoryDetailPage.tsx:215, 249` | Code-level |
| BUG-10 | P3 | Test `editorLayoutAndUi.test.ts:714` can never pass (double-escaped regexes) and asserts the old single-scroll Asset Library layout | `frontend/tests/editorLayoutAndUi.test.ts:722-730` | Confirmed |
| BUG-11 | P3 | Split and merge errors use `alert()` instead of the editor notice; split uses the stale `scenes` closure instead of `latestScenesRef` | `StoryDetailPage.tsx:898-918` | Code-level |
| BUG-12 | P3 | Two clips sharing one audio URL (for example after Duplicate scene) share one cached `<audio>` element and fight over `currentTime` | `editorAudioManager.ts` `getOrCreateAudio` | Code-level |

## E. Backend unit test failures

| Test | Reason | Classification |
|---|---|---|
| `ai-director-lifecycle` Stage 4: cancelling during Remotion render | Export id is empty (`actual: ''`, expected `export-stage4-106`), so the cancel can't reach the running export | Probable product bug, not investigated further |
| `video-generation` Ken Burns | BUG-3 | Product bug |
| Hindi audition (4 files) | Kokoro output `.wav` not on disk | Environment (needs local Kokoro model) |
| Voice preview and narration persistence | "mock TTS provider only available when NODE_ENV=test"; the `test:unit` script doesn't set it | Test-harness issue |
| (5th failure is the parent suite of the AI Director subtest) | n/a | n/a |

## F. Not verified

- Real browser UI runs (Playwright isn't installed in `frontend`/`backend`), so there are no measured frame times, memory or rerender counts.
- Remotion preview vs. exported MP4 parity, output dimensions for the four formats, audio/video sync in MP4.
- Google Flow, Fish Audio, Kokoro and Gemini integrations (need credentials or local models).
- Character consistency, walking/turning and lip-sync visual quality.

## G. Fix status (second pass, branch `ai_media_studio`)

| ID | Fix | Verified by |
|---|---|---|
| BUG-1 | Autosave moved into `utils/autosaveQueue.ts`: saves run one at a time in order. Split, merge, regenerate, restore-version and generate-scenes save pending edits first (and stop with a notice if that fails). `loadStoryData` saves pending edits before reloading and drops edits made against the old state | `editorAutosave.test.ts` (7 tests, including the split race) |
| BUG-2 | Undo/redo saves send `reconcileSceneSet`; the backend restores soft-deleted scenes in the snapshot and soft-deletes scenes not in it. Ordinary late saves skip soft-deleted rows instead of writing into them | Live check against `localhost:5001` with a throwaway story (14/14: undo delete, undo/redo add, undo split, ghost writes, empty-list guard); story deleted afterwards |
| BUG-3 | Regexes single-escaped in `production.ts` and `ffmpeg-video.provider.ts` | `video-generation.test.ts` now passes |
| BUG-4 | Parser regexes single-escaped. The sentence split matters: a prose sentence in a paragraph with character actions was silently dropped from narration | New parser test (fails without the fix, passes with it) |
| BUG-5 | Pending edit sent with `keepalive` on unmount and `pagehide`; `beforeunload` warns while a save is pending | `editorAutosave.test.ts` |
| BUG-6 | Ripple off is now a roll edit (the next scene absorbs the change), so the timeline stays contiguous and survives reload and export | `editorTimingAndFormats.test.ts` |
| BUG-7 | `square_1_1` and `portrait_4_5` added end to end; editor format chips save the format; Export and Story details map all four | `editorTimingAndFormats.test.ts` |
| BUG-8 | `utils/sceneSpeechTiming.ts` mirrors export's speech timing; the timeline, preview audio and timing engine use it. Dragging or trimming a dialogue clip updates the stored schedule export trusts. Frontend and backend schedule engines checked to give identical output | `editorTimingAndFormats.test.ts`, parity script |
| BUG-9 | Editor minimum scene length is 2.0 s (matches export); scenes over 120 s show a warning | `editorTimingAndFormats.test.ts` |
| BUG-10 | Test regexes single-escaped; one assertion updated to the new independently scrolling folder tree | Passes |
| BUG-11 | Split/merge/regenerate errors use the editor notice; split/merge use the latest scenes | Source assertion in `editorAutosave.test.ts` |
| BUG-12 | One audio element per clip | Type-check only (needs a browser to exercise) |
| PERF-2 | Production config fetched once per load | Type-check only |
| AI Director stage 4 | Product bug: status polls overwrote the in-memory export id, so cancel could not reach the render. Export id is now persisted at once and never erased by a refresh | `ai-director-lifecycle.test.ts` 9/9 |
| Test harness | `test:unit` runs with `NODE_ENV=test` (`tests/setup-env.ts`) | Voice preview test passes |

**Not fixed:** PERF-1 (whole editor re-rendering every frame while playing) needs the playhead clock isolated from the page tree, a larger refactor that should be measured in a browser first. Speech schedules are now cached per scene, which removes the per-frame schedule rebuild.

**Test fixtures changed:** two Timeline render tests used a scene with generated audio but no stored speech schedule, a shape the backend doesn't produce. With export-accurate timing their second dialogue clip became too narrow to show its status chip. The fixtures now carry the schedule their positions imply; the assertions are unchanged.

**Checks after the fixes:** frontend `tsc` and `vite build` pass, tests 56/56. Backend `tsc` and `prisma validate` pass, tests 369/370 (the remaining failure needs the local Kokoro model).

Earlier in the audit: restored the `PROJECT ID` label in `AssetLibraryPage.tsx` after a rename had broken a test.

## H. Recommended order

1. BUG-1 and BUG-5: autosave flush/cancel discipline (small change, removes the data corruption).
2. BUG-3 and BUG-4: fix the four double-escaped regexes and add parser tests.
3. BUG-2: decide the undo policy for server-side operations, and filter soft-deleted rows in the batch save.
4. BUG-7 and BUG-8: persist all four formats; use one narration/dialogue start source shared by the timeline, preview and export.
5. PERF-1: isolate the playhead clock from the page tree (ref plus subscription, or memoised children), then measure.
6. Run Remotion render tests and a real four-format MP4 export with `ffprobe` checks.
