import test from "node:test";
import assert from "node:assert/strict";
import {
  FlowBrowserWorker,
  FLOW_TAB_ROLES,
  extractGoogleFlowCharacterReference,
  detectFlowRouteType,
} from "../src/flow-browser.mjs";

test("Google Flow Character Routing & Route Extraction Suite", async (t) => {
  await t.test("1. extractGoogleFlowCharacterReference extracts character create route", () => {
    const parsed = extractGoogleFlowCharacterReference(
      "https://flow.google.com/project/2ea32335-0e57-4d1a-9e1e-98fa3cd491e8/character",
    );
    assert.ok(parsed);
    assert.equal(parsed.projectId, "2ea32335-0e57-4d1a-9e1e-98fa3cd491e8");
    assert.equal(parsed.characterId, null);
    assert.equal(parsed.routeType, "character-create");
    assert.equal(
      parsed.url,
      "https://flow.google.com/project/2ea32335-0e57-4d1a-9e1e-98fa3cd491e8/character",
    );
  });

  await t.test("2. extractGoogleFlowCharacterReference extracts character editor route with characterId", () => {
    const parsed = extractGoogleFlowCharacterReference(
      "https://flow.google.com/project/2ea32335-0e57-4d1a-9e1e-98fa3cd491e8/character/char-987654321",
    );
    assert.ok(parsed);
    assert.equal(parsed.projectId, "2ea32335-0e57-4d1a-9e1e-98fa3cd491e8");
    assert.equal(parsed.characterId, "char-987654321");
    assert.equal(parsed.routeType, "character-editor");
    assert.equal(
      parsed.url,
      "https://flow.google.com/project/2ea32335-0e57-4d1a-9e1e-98fa3cd491e8/character/char-987654321",
    );
  });

  await t.test("3. extractGoogleFlowCharacterReference parses labs.google host and trailing slashes", () => {
    const parsed = extractGoogleFlowCharacterReference(
      "https://labs.google/flow/project/proj-xyz/character/char-abc/",
    );
    assert.ok(parsed);
    assert.equal(parsed.projectId, "proj-xyz");
    assert.equal(parsed.characterId, "char-abc");
    assert.equal(parsed.routeType, "character-editor");
  });

  await t.test("4. extractGoogleFlowCharacterReference rejects image-editor edit routes and non-flow hosts", () => {
    // Image editor route must NOT be recognized as character route
    assert.equal(
      extractGoogleFlowCharacterReference(
        "https://flow.google.com/project/proj-123/edit/70867243-142c-4cfd-902f-6d3ace8bc324",
      ),
      null,
    );

    // Root project route is not character route
    assert.equal(
      extractGoogleFlowCharacterReference(
        "https://flow.google.com/project/proj-123",
      ),
      null,
    );

    // Non-flow hostname
    assert.equal(
      extractGoogleFlowCharacterReference(
        "https://example.com/project/proj-123/character",
      ),
      null,
    );
  });

  await t.test("5. detectFlowRouteType correctly classifies all Flow route types", () => {
    assert.equal(
      detectFlowRouteType("https://flow.google.com/project/p1/character"),
      "character-create",
    );
    assert.equal(
      detectFlowRouteType("https://flow.google.com/project/p1/character/c1"),
      "character-editor",
    );
    assert.equal(
      detectFlowRouteType("https://flow.google.com/project/p1/edit/e1"),
      "image-editor",
    );
    assert.equal(
      detectFlowRouteType("https://flow.google.com/project/p1"),
      "project",
    );
    assert.equal(
      detectFlowRouteType("https://google.com/search"),
      "unknown",
    );
  });

  await t.test("6. Left-nav Characters navigation clicks button and resolves workspace", async () => {
    const worker = new FlowBrowserWorker();
    let clickedNavButton = false;
    let navigatedUrl = "https://flow.google.com/project/proj-100";

    const mockPage = {
      url: () => navigatedUrl,
      isClosed: () => false,
      bringToFront: async () => {},
      getByRole: (role, opts) => {
        if (role === "navigation") {
          return {
            getByRole: (childRole, childOpts) => ({
              count: async () => (childOpts?.name === "Characters" ? 1 : 0),
              first: () => ({
                click: async () => {
                  clickedNavButton = true;
                  navigatedUrl = "https://flow.google.com/project/proj-100/character";
                },
              }),
            }),
          };
        }
        if (role === "button" && opts?.name === "Characters") {
          return {
            count: async () => 1,
            first: () => ({
              click: async () => {
                clickedNavButton = true;
                navigatedUrl = "https://flow.google.com/project/proj-100/character";
              },
            }),
          };
        }
        if (role === "button" && /Format/i.test(opts?.name || "")) {
          return { count: async () => 1 };
        }
        if (role === "button" && /Select model family/i.test(opts?.name || "")) {
          return { count: async () => 1 };
        }
        if (role === "button" && /Start generation/i.test(opts?.name || "")) {
          return { count: async () => 1 };
        }
        return { count: async () => 0 };
      },
      getByPlaceholder: (regex) => ({
        count: async () => (regex.test("Describe your character") ? 1 : 0),
      }),
      locator: () => ({
        count: async () => 0,
        first: () => ({ click: async () => {} }),
      }),
      waitForURL: async () => {},
      evaluate: async () => null,
      on: () => {},
    };

    worker.registerFlowPage(mockPage, {
      role: FLOW_TAB_ROLES.CHARACTER,
      projectId: "proj-100",
    });

    const result = await worker.navigateToCharacterTab("proj-100");
    assert.equal(clickedNavButton, true);
    assert.equal(result.success, true);
    assert.equal(result.url, "https://flow.google.com/project/proj-100/character");
    assert.equal(result.diagnostics.promptTextbox.found, true);
    assert.equal(result.diagnostics.formatButtons.found, true);
    assert.equal(result.diagnostics.modelSelector.found, true);
    assert.equal(result.diagnostics.generateButton.found, true);
  });

  await t.test("6b. Browser launch moves the character-role tab into the Characters workspace", async () => {
    const worker = new FlowBrowserWorker();
    let bgUrl = "https://flow.google.com/project/proj-launch";
    let charUrl = "https://flow.google.com/project/proj-launch";
    let characterNavClicked = false;

    const makePage = (role) => ({
      url: () => role === "background" ? bgUrl : charUrl,
      isClosed: () => false,
      bringToFront: async () => {},
      on: () => {},
      evaluate: async () => null,
      getByRole: (name, options) => {
        if (name === "navigation") {
          return {
            count: async () => 1,
            first() { return this; },
            isVisible: async () => true,
            getByRole: (childRole, childOptions) => ({
              count: async () =>
                childRole === "button" && childOptions?.name === "Characters" ? 1 : 0,
              first: () => ({
                isVisible: async () => true,
                isEnabled: async () => true,
                click: async () => {
                  characterNavClicked = true;
                  charUrl = "https://flow.google.com/project/proj-launch/character";
                },
              }),
            }),
          };
        }
        if (name === "button" && /Format/i.test(options?.name || "")) {
          return { count: async () => 1 };
        }
        if (name === "button" && /Select model family/i.test(options?.name || "")) {
          return { count: async () => 1 };
        }
        if (name === "button" && /Start generation/i.test(options?.name || "")) {
          return { count: async () => 1 };
        }
        if (name === "textbox") return { count: async () => 1 };
        return { count: async () => 0 };
      },
      getByPlaceholder: () => ({ count: async () => 1 }),
      locator: () => ({
        count: async () => 0,
        first: () => ({ click: async () => {} }),
      }),
      waitForURL: async () => {},
    });

    const backgroundPage = makePage("background");
    const characterPage = makePage("character");

    worker.context = {
      pages: () => [backgroundPage, characterPage],
      on: () => {},
      newPage: async () => {
        throw new Error("Unexpected duplicate tab creation");
      },
    };
    worker.getSessionStatus = async () => ({
      connected: true,
      tabs: {
        background: { open: true, url: bgUrl },
        character: { open: true, url: charUrl },
      },
    });

    const session = await worker.launch(
      "https://flow.google.com/project/proj-launch",
    );

    assert.equal(characterNavClicked, true);
    assert.equal(bgUrl, "https://flow.google.com/project/proj-launch");
    assert.equal(charUrl, "https://flow.google.com/project/proj-launch/character");
    assert.equal(session.tabs.character.url, charUrl);
    assert.equal(worker.getFlowPage(FLOW_TAB_ROLES.BACKGROUND), backgroundPage);
    assert.equal(worker.getFlowPage(FLOW_TAB_ROLES.CHARACTER), characterPage);
  });

  await t.test("6c. Failed sidebar navigation falls back to the verified character route", async () => {
    const worker = new FlowBrowserWorker();
    let currentUrl = "https://flow.google.com/project/proj-fallback";
    let gotoUrl = null;

    const page = {
      url: () => currentUrl,
      isClosed: () => false,
      bringToFront: async () => {},
      goto: async (url) => {
        gotoUrl = url;
        currentUrl = url;
      },
      getByRole: (role, options) => {
        if (role === "navigation") {
          return {
            count: async () => 1,
            first() { return this; },
            isVisible: async () => true,
            getByRole: () => ({
              count: async () => 1,
              first: () => ({
                isVisible: async () => true,
                isEnabled: async () => true,
                click: async () => {
                  // Simulate Angular accepting the click without routing.
                },
              }),
            }),
          };
        }
        return { count: async () => 0 };
      },
      waitForURL: async () => {},
      getByPlaceholder: () => ({ count: async () => 0 }),
      locator: () => ({ count: async () => 0 }),
      evaluate: async () => null,
      on: () => {},
    };

    worker.registerFlowPage(page, {
      role: FLOW_TAB_ROLES.CHARACTER,
      projectId: "proj-fallback",
    });

    const result = await worker.navigateToCharacterTab("proj-fallback");

    assert.equal(
      gotoUrl,
      "https://flow.google.com/project/proj-fallback/character",
    );
    assert.equal(result.success, true);
    assert.equal(result.routeType, "character-create");
    assert.equal(result.url, currentUrl);
    assert.equal(result.navigationMethod, "direct-route-fallback");
  });

  await t.test("7. openGoogleFlowCharacterEditor navigates directly to existing character URL", async () => {
    const worker = new FlowBrowserWorker();
    let navigatedTo = "";

    const mockPage = {
      url: () => navigatedTo || "https://flow.google.com/project/proj-200",
      isClosed: () => false,
      bringToFront: async () => {},
      goto: async (url) => {
        navigatedTo = url;
      },
      getByRole: () => ({ count: async () => 0 }),
      getByPlaceholder: () => ({ count: async () => 0 }),
      locator: () => ({ count: async () => 0 }),
      evaluate: async () => null,
      on: () => {},
    };

    worker.registerFlowPage(mockPage, {
      role: FLOW_TAB_ROLES.CHARACTER,
      projectId: "proj-200",
    });

    const result = await worker.openGoogleFlowCharacterEditor({
      projectId: "proj-200",
      characterId: "char-special-1",
    });

    assert.equal(result.success, true);
    assert.equal(result.projectId, "proj-200");
    assert.equal(result.characterId, "char-special-1");
    assert.equal(
      result.url,
      "https://flow.google.com/project/proj-200/character/char-special-1",
    );
  });

  await t.test("8. createJob keeps Character role when scene context is also present", () => {
    const worker = new FlowBrowserWorker();
    const job = worker.createJob({
      characterId: "studio-character-1",
      characterName: "Milo",
      sceneId: "scene-associated-with-character",
      storyId: "story-1",
      projectUrl: "https://flow.google.com/project/proj-character",
      view: "front",
      prompt: "Create Milo as a reusable character.",
      pageRole: FLOW_TAB_ROLES.CHARACTER,
    });

    assert.equal(job.targetType, "character");
    assert.equal(job.pageRole, FLOW_TAB_ROLES.CHARACTER);
    assert.equal(job.characterId, "studio-character-1");
    assert.equal(job.googleFlowProjectId, "proj-character");
    assert.equal(job.sceneId, undefined);
  });

  await t.test("9. requestGeneration dispatches Character jobs to the Character submit handler", async () => {
    const worker = new FlowBrowserWorker();
    const page = {
      isClosed: () => false,
      url: () => "https://flow.google.com/project/proj-character/character",
    };
    worker.registerFlowPage(page, {
      role: FLOW_TAB_ROLES.CHARACTER,
      projectId: "proj-character",
    });

    const job = worker.createJob({
      targetType: "character",
      pageRole: FLOW_TAB_ROLES.CHARACTER,
      characterId: "studio-character-2",
      characterName: "Milo",
      projectUrl: "https://flow.google.com/project/proj-character",
      view: "front",
      prompt: "Create Milo.",
    });
    job.status = "prompt_ready";
    worker.recoverActiveJobLock = () => {};
    worker.resolveJobPage = async () => page;

    let calledWithPage = null;
    worker.submitCharacterPrompt = async (receivedJob, confirmation, targetPage) => {
      calledWithPage = targetPage;
      receivedJob.status = "generation_submitted";
      return receivedJob;
    };
    worker.detectInterfaceMode = async () => {
      throw new Error("Character jobs must not use the generic Agent/Background detector.");
    };

    const result = await worker.requestGeneration(job.id, {
      confirmGenerate: true,
      referenceConfirmed: true,
    });

    assert.equal(result, job);
    assert.equal(calledWithPage, page);
    assert.equal(job.status, "generation_submitted");
  });

  await t.test("10. submitCharacterPrompt uses the Character prompt and Character Start generation button", async () => {
    const worker = new FlowBrowserWorker();
    const pageUrl = "https://flow.google.com/project/proj-character/character";
    let enteredPrompt = "";
    let clickedGenerate = false;
    const prompt = {
      isVisible: async () => true,
      isEnabled: async () => true,
      click: async () => {},
      fill: async (value) => { enteredPrompt = value; },
      innerText: async () => enteredPrompt,
    };
    const button = {
      isVisible: async () => true,
      isEnabled: async () => true,
      getAttribute: async () => null,
      click: async () => { clickedGenerate = true; },
    };
    const page = {
      isClosed: () => false,
      url: () => pageUrl,
      locator: (selector) => {
        if (selector.includes("flow-character-prompt-box") && selector.includes("contenteditable")) {
          return { count: async () => 1, nth: () => prompt };
        }
        if (selector.includes("flow-character-prompt-box") && selector.includes("button[aria-label")) {
          return { count: async () => 1, nth: () => button };
        }
        if (selector.includes("img.character-tile-thumbnail")) {
          return { count: async () => 0 };
        }
        return { count: async () => 0 };
      },
      on: () => {},
    };
    worker.registerFlowPage(page, {
      role: FLOW_TAB_ROLES.CHARACTER,
      projectId: "proj-character",
    });
    worker.getCharacterOutputBaseline = async () => ({ identifiers: new Set() });
    worker.startImageResponseCapture = async () => new Map();
    worker.monitorCharacterGenerationAndDownload = async () => {};

    const job = worker.createJob({
      targetType: "character",
      pageRole: FLOW_TAB_ROLES.CHARACTER,
      characterId: "studio-character-3",
      characterName: "Milo",
      projectUrl: "https://flow.google.com/project/proj-character",
      view: "front",
      prompt: "Create a full-body reusable character named Milo.",
    });

    await worker.submitCharacterPrompt(
      job,
      { confirmGenerate: true, referenceConfirmed: true },
      page,
    );

    assert.equal(enteredPrompt, job.prompt);
    assert.equal(clickedGenerate, true);
    assert.equal(job.status, "generation_submitted");
    assert.match(job.submitSelectorUsed, /flow-character-prompt-box/);
  });

  await t.test("11. Character targetType wins over an incidental sceneId during image import", async () => {
    const worker = new FlowBrowserWorker();
    worker.backendUrl = "http://127.0.0.1:9999";
    const originalFetch = global.fetch;
    const requests = [];
    global.fetch = async (url, options) => {
      requests.push(String(url));
      if (String(url).includes("/import-flow")) {
        return {
          ok: true,
          json: async () => ({
            success: true,
            result: {
              assetId: "flow-character-asset-1",
              url: "/storage/characters/milo.png",
              storagePath: "storage/characters/milo.png",
            },
          }),
        };
      }
      if (String(url).includes("/assets")) {
        return {
          ok: true,
          json: async () => ({
            success: true,
            asset: { id: "flow-character-asset-1", url: "/storage/characters/milo.png" },
          }),
        };
      }
      throw new Error("Unexpected backend route: " + url);
    };

    try {
      const job = worker.createJob({
        targetType: "character",
        pageRole: FLOW_TAB_ROLES.CHARACTER,
        characterId: "studio-character-4",
        characterName: "Milo",
        view: "front",
        prompt: "Milo character reference",
      });
      job.sceneId = "scene-context-only";
      await worker.importDownloadedAsset(
        job,
        Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAALUlEQVRYR+3QQREAAAzCQPr39g4fXgYk0L2Sqm8cAAAAAAAAAAAAAAAAAAB+1gO4/AH4rE2gOAAAAABJRU5ErkJggg==",
          "base64",
        ),
        { mimeType: "image/png", extension: "png" },
      );

      assert.ok(requests.some((url) => url.includes("/api/character-studio/characters/studio-character-4/import-flow")));
      assert.ok(requests.some((url) => url.includes("/api/character-studio/characters/studio-character-4/assets")));
      assert.ok(requests.every((url) => !url.includes("/api/background-studio/import-flow")));
      assert.equal(job.status, "completed");
    } finally {
      global.fetch = originalFetch;
    }
  });

  await t.test("12. createJob retains the saved Google Flow character editor reference", () => {
    const worker = new FlowBrowserWorker();
    const job = worker.createJob({
      targetType: "character",
      pageRole: FLOW_TAB_ROLES.CHARACTER,
      characterId: "studio-char-mapped",
      characterName: "Mili",
      projectUrl: "https://flow.google.com/project/proj-mapped",
      googleFlowCharacterId: "flow-char-mapped",
      googleFlowCharacterUrl:
        "https://flow.google.com/project/proj-mapped/character/flow-char-mapped",
      assetType: "turnaround",
      view: "front-left",
      prompt: "Create one clean front-left view.",
    });

    assert.equal(job.googleFlowCharacterId, "flow-char-mapped");
    assert.equal(
      job.googleFlowCharacterUrl,
      "https://flow.google.com/project/proj-mapped/character/flow-char-mapped",
    );
    assert.equal(job.isMasterReference, false);
  });

  await t.test("13. saved Character editor prompt and submit are scoped to its live prompt box", async () => {
    const worker = new FlowBrowserWorker();
    const prompt = {
      isVisible: async () => true,
      isEnabled: async () => true,
      getAttribute: async (name) =>
        name === "aria-label" ? "What do you want to change?" : null,
      locator: (selector) => ({
        count: async () => selector.includes("ancestor::flow-base-prompt-box") ? 1 : 0,
        locator: () => ({
          count: async () => 1,
          nth: () => submit,
        }),
      }),
    };
    const submit = {
      isVisible: async () => true,
      isEnabled: async () => true,
      getAttribute: async (name) =>
        name === "aria-label" ? "Start generation" : null,
      click: async () => {},
    };
    const page = {
      isClosed: () => false,
      url: () => "https://flow.google.com/project/proj-mapped/character/flow-char-mapped",
      waitForTimeout: async () => {},
      locator: (selector) => ({
        count: async () =>
          selector.includes(".agent-panel-prompt-box flow-rich-text-editor.prompt-input [role=\"textbox\"]")
            ? 1
            : 0,
        nth: () => prompt,
      }),
    };

    const promptResult = await worker.findCharacterEditorPromptEditor(page);
    const submitResult = await worker.findCharacterEditorSubmitButton(page, {
      promptLocator: promptResult.locator,
    });

    assert.equal(promptResult.locator, prompt);
    assert.match(promptResult.selector, /agent-panel-prompt-box/);
    assert.equal(submitResult.locator, submit);
    assert.match(submitResult.selector, /ancestor::flow-base-prompt-box/);
  });

  await t.test("14. prepareJob opens the mapped saved Character editor and fills its change prompt", async () => {
    const worker = new FlowBrowserWorker();
    let currentUrl = "https://flow.google.com/project/proj-mapped/character";
    let openedEditorArgs = null;
    let filledPrompt = "";

    const prompt = {
      isVisible: async () => true,
      isEnabled: async () => true,
      fill: async (value) => { filledPrompt = value; },
      click: async () => {},
    };
    const page = {
      isClosed: () => false,
      url: () => currentUrl,
      goto: async (url) => { currentUrl = url; },
      bringToFront: async () => {},
      locator: () => ({ count: async () => 0 }),
      on: () => {},
    };

    worker.context = {};
    worker.registerFlowPage(page, {
      role: FLOW_TAB_ROLES.CHARACTER,
      projectId: "proj-mapped",
    });
    worker.resolveJobPage = async () => page;
    worker.navigateToCharacterTab = async () => ({
      success: true,
      page,
      url: currentUrl,
      routeType: "character-create",
    });
    worker.openGoogleFlowCharacterEditor = async (args) => {
      openedEditorArgs = args;
      currentUrl =
        "https://flow.google.com/project/proj-mapped/character/flow-char-mapped";
      return {
        success: true,
        page,
        url: currentUrl,
        projectId: "proj-mapped",
        characterId: "flow-char-mapped",
        routeType: "character-editor",
      };
    };
    worker.findCharacterEditorPromptEditor = async () => ({
      locator: prompt,
      selector: "flow-edit-image-prompt-box prompt",
    });
    worker.fillFlowPrompt = async (_page, locator, value) => locator.fill(value);
    worker.attachCharacterReferences = async () => {};

    const job = worker.createJob({
      targetType: "character",
      pageRole: FLOW_TAB_ROLES.CHARACTER,
      characterId: "studio-char-mapped",
      characterName: "Mili",
      projectUrl: "https://flow.google.com/project/proj-mapped",
      googleFlowCharacterId: "flow-char-mapped",
      googleFlowCharacterUrl:
        "https://flow.google.com/project/proj-mapped/character/flow-char-mapped",
      assetType: "turnaround",
      view: "front-left",
      prompt: "Create one standalone front-left view.",
    });

    const prepared = await worker.prepareJob(job.id);

    assert.equal(openedEditorArgs.projectId, "proj-mapped");
    assert.equal(openedEditorArgs.characterId, "flow-char-mapped");
    assert.equal(prepared.status, "prompt_ready");
    assert.equal(job.characterPromptMode, "edit");
    assert.equal(filledPrompt, job.prompt);
    assert.equal(job.googleFlowCharacterId, "flow-char-mapped");
  });

  await t.test("14b. saved Character prompt waits for Angular to mount the editor after navigation", async () => {
    const worker = new FlowBrowserWorker();
    let firstPromptSelectorCalls = 0;
    let waitCalls = 0;
    const prompt = {
      isVisible: async () => true,
      isEnabled: async () => true,
      getAttribute: async (name) =>
        name === "aria-label" ? "What do you want to change?" : null,
    };
    const page = {
      isClosed: () => false,
      url: () => "https://flow.google.com/project/proj-mapped/character/flow-char-mapped",
      waitForTimeout: async () => { waitCalls += 1; },
      locator: (selector) => ({
        count: async () => {
          if (selector.includes(".agent-panel-prompt-box flow-rich-text-editor.prompt-input [role=\"textbox\"]")) {
            firstPromptSelectorCalls += 1;
            return firstPromptSelectorCalls >= 3 ? 1 : 0;
          }
          return 0;
        },
        nth: () => prompt,
      }),
    };

    const result = await worker.findCharacterEditorPromptEditor(page, {
      timeoutMs: 1000,
      pollIntervalMs: 1,
    });

    assert.equal(result.locator, prompt);
    assert.ok(result.waitedMs >= 0);
    assert.ok(firstPromptSelectorCalls >= 3);
    assert.ok(waitCalls >= 1);
  });

  await t.test("14c. saved Character submit lookup waits for the submit control after prompt mount", async () => {
    const worker = new FlowBrowserWorker();
    let submitLookupCount = 0;
    let waitCalls = 0;
    const prompt = {
      isVisible: async () => true,
      isEnabled: async () => true,
      getAttribute: async () => "What do you want to change?",
      locator: (selector) => ({
        count: async () => selector.includes("ancestor::flow-base-prompt-box") ? 1 : 0,
        locator: () => ({
          count: async () => {
            submitLookupCount += 1;
            return submitLookupCount >= 3 ? 1 : 0;
          },
          nth: () => submit,
        }),
      }),
    };
    const submit = {
      isVisible: async () => true,
      isEnabled: async () => true,
      getAttribute: async (name) =>
        name === "aria-label" ? "Start generation" : null,
    };
    const page = {
      isClosed: () => false,
      url: () => "https://flow.google.com/project/proj-mapped/character/flow-char-mapped",
      waitForTimeout: async () => { waitCalls += 1; },
      locator: () => ({ count: async () => 0 }),
    };

    const result = await worker.findCharacterEditorSubmitButton(page, {
      promptLocator: prompt,
      timeoutMs: 1000,
      pollIntervalMs: 1,
    });

    assert.equal(result.locator, submit);
    assert.ok(submitLookupCount >= 3);
    assert.ok(waitCalls >= 1);
  });

  await t.test("15. submitCharacterPrompt submits a directional view from the saved Character editor", async () => {
    const worker = new FlowBrowserWorker();
    const page = {
      isClosed: () => false,
      url: () => "https://flow.google.com/project/proj-mapped/character/flow-char-mapped",
    };
    let filledPrompt = "";
    let clickedSend = false;
    const prompt = {
      fill: async (value) => { filledPrompt = value; },
      isVisible: async () => true,
      isEnabled: async () => true,
    };
    const submit = {
      isVisible: async () => true,
      isEnabled: async () => true,
      getAttribute: async () => null,
      click: async () => { clickedSend = true; },
    };

    worker.registerFlowPage(page, {
      role: FLOW_TAB_ROLES.CHARACTER,
      projectId: "proj-mapped",
    });
    worker.findCharacterEditorPromptEditor = async () => ({
      locator: prompt,
      selector: "flow-edit-image-prompt-box prompt",
    });
    worker.findCharacterEditorSubmitButton = async () => ({
      locator: submit,
      selector: "flow-edit-image-prompt-box send button",
    });
    worker.fillFlowPrompt = async (_page, locator, value) => locator.fill(value);
    worker.getCharacterOutputBaseline = async () => ({ identifiers: new Set() });
    worker.startImageResponseCapture = async () => new Map();
    worker.monitorCharacterGenerationAndDownload = async () => {};

    const job = worker.createJob({
      targetType: "character",
      pageRole: FLOW_TAB_ROLES.CHARACTER,
      characterId: "studio-char-mapped",
      characterName: "Mili",
      projectUrl: "https://flow.google.com/project/proj-mapped",
      googleFlowCharacterId: "flow-char-mapped",
      assetType: "turnaround",
      view: "back",
      prompt: "Create one standalone rear view with no text.",
    });
    job.characterPromptMode = "edit";

    const result = await worker.submitCharacterPrompt(
      job,
      { confirmGenerate: true, referenceConfirmed: true },
      page,
    );

    assert.equal(filledPrompt, job.prompt);
    assert.equal(clickedSend, true);
    assert.equal(result.status, "generation_submitted");
    assert.equal(job.googleFlowCharacterId, "flow-char-mapped");
    assert.match(job.submitSelectorUsed, /flow-edit-image-prompt-box/);
  });


  await t.test("16. sync refreshes the mapped saved Flow character instead of reusing it by name", async () => {
    const worker = new FlowBrowserWorker();
    const page = {
      isClosed: () => false,
      url: () => "https://flow.google.com/project/proj-refresh/character/flow-char-existing",
    };
    worker.context = {};
    worker.navigateToCharacterTab = async (projectId) => ({
      success: true,
      page,
      url: `https://flow.google.com/project/${projectId}/character`,
    });

    let preparedJob = null;
    worker.prepareJob = async (jobId) => {
      preparedJob = worker.jobs.get(jobId);
      preparedJob.status = "prompt_ready";
      return preparedJob;
    };
    worker.requestGeneration = async (jobId) => {
      const job = worker.jobs.get(jobId);
      job.status = "completed";
      job.googleFlowCharacterId = "flow-char-existing";
      job.googleFlowCharacterUrl =
        "https://flow.google.com/project/proj-refresh/character/flow-char-existing";
      return job;
    };

    const result = await worker.synchronizeCharacter({
      characterId: "studio-char-owl",
      characterName: "उल्लू दादाजी",
      description: "Species: elderly anthropomorphic owl",
      referenceImagePath: "/storage/characters/owl-master-v2.png",
      googleFlowCharacterId: "flow-char-existing",
      googleFlowCharacterUrl:
        "https://flow.google.com/project/proj-refresh/character/flow-char-existing",
      projectUrl: "https://flow.google.com/project/proj-refresh",
      storyId: "story-owl",
      sourceFingerprint: "sha256-new-master",
    });

    assert.equal(result.success, true);
    assert.equal(result.flowCharacterId, "flow-char-existing");
    assert.equal(
      preparedJob.googleFlowCharacterId,
      "flow-char-existing",
      "a changed master must update the exact mapped Flow Character ID",
    );
    assert.equal(preparedJob.isMasterReference, true);
    assert.equal(preparedJob.syncOnly, true);
    assert.deepEqual(
      preparedJob.uploadedReferences,
      ["/storage/characters/owl-master-v2.png"],
    );
    assert.match(preparedJob.prompt, /already-saved Google Flow Character/i);
    assert.match(preparedJob.prompt, /newly approved canonical master reference/i);
  });


  await t.test("6d. Media filter bar Characters button navigates to character page", async () => {
    const worker = new FlowBrowserWorker();
    let clickedFilterBtn = false;
    let currentUrl = "https://flow.google.com/project/proj-200";

    const page = {
      url: () => currentUrl,
      isClosed: () => false,
      bringToFront: async () => {},
      locator: (selector) => {
        if (selector === 'flow-media-filter-bar button[aria-label="Characters"]') {
          return {
            count: async () => 1,
            first: () => ({
              isVisible: async () => true,
              getAttribute: async (name) => (name === "aria-pressed" ? "false" : null),
              click: async () => {
                clickedFilterBtn = true;
                currentUrl = "https://flow.google.com/project/proj-200/character";
              },
            }),
          };
        }
        // mat-nav-list fallback: not found
        return {
          count: async () => 0,
          waitFor: async () => { throw new Error("not found"); },
        };
      },
      getByRole: () => ({ count: async () => 0 }),
      getByPlaceholder: () => ({ count: async () => 0 }),
      waitForURL: async () => {},
      evaluate: async () => null,
      on: () => {},
    };

    worker.registerFlowPage(page, {
      role: FLOW_TAB_ROLES.CHARACTER,
      projectId: "proj-200",
    });

    const result = await worker.navigateToCharacterTab("proj-200");
    assert.equal(clickedFilterBtn, true, "should click the media filter bar Characters button");
    assert.equal(result.success, true);
    assert.equal(result.url, "https://flow.google.com/project/proj-200/character");
    assert.equal(result.navigationMethod, "media-filter-bar");
    assert.equal(result.navigationDiagnostics.clickSource, "media-filter-bar");
  });

  await t.test("6e. Media filter bar click only filters library (URL unchanged) → direct route fallback", async () => {
    const worker = new FlowBrowserWorker();
    let currentUrl = "https://flow.google.com/project/proj-201";
    let gotoUrl = null;

    const page = {
      url: () => currentUrl,
      isClosed: () => false,
      bringToFront: async () => {},
      goto: async (url) => {
        gotoUrl = url;
        currentUrl = url;
      },
      locator: (selector) => {
        if (selector === 'flow-media-filter-bar button[aria-label="Characters"]') {
          return {
            count: async () => 1,
            first: () => ({
              isVisible: async () => true,
              getAttribute: async (name) => (name === "aria-pressed" ? "false" : null),
              // Click filters the view but does NOT change the URL.
              click: async () => {},
            }),
          };
        }
        return {
          count: async () => 0,
          waitFor: async () => { throw new Error("not found"); },
        };
      },
      getByRole: () => ({ count: async () => 0 }),
      getByPlaceholder: () => ({ count: async () => 0 }),
      waitForURL: async () => {},
      evaluate: async () => null,
      on: () => {},
    };

    worker.registerFlowPage(page, {
      role: FLOW_TAB_ROLES.CHARACTER,
      projectId: "proj-201",
    });

    const result = await worker.navigateToCharacterTab("proj-201");
    assert.equal(
      gotoUrl,
      "https://flow.google.com/project/proj-201/character",
      "should fall back to direct goto when URL did not change after click",
    );
    assert.equal(result.success, true);
    assert.equal(result.navigationMethod, "direct-route-fallback");
    assert.equal(result.navigationDiagnostics.directNavigationFallback, true);
    assert.equal(result.navigationDiagnostics.clickSource, "media-filter-bar");
  });

  await t.test("6f. Media filter bar button already active (aria-pressed=true) → no click → direct route", async () => {
    const worker = new FlowBrowserWorker();
    let currentUrl = "https://flow.google.com/project/proj-202";
    let clickCount = 0;
    let gotoUrl = null;

    const page = {
      url: () => currentUrl,
      isClosed: () => false,
      bringToFront: async () => {},
      goto: async (url) => {
        gotoUrl = url;
        currentUrl = url;
      },
      locator: (selector) => {
        if (selector === 'flow-media-filter-bar button[aria-label="Characters"]') {
          return {
            count: async () => 1,
            first: () => ({
              isVisible: async () => true,
              // Already selected
              getAttribute: async (name) => (name === "aria-pressed" ? "true" : null),
              click: async () => { clickCount += 1; },
            }),
          };
        }
        return {
          count: async () => 0,
          waitFor: async () => { throw new Error("not found"); },
        };
      },
      getByRole: () => ({ count: async () => 0 }),
      getByPlaceholder: () => ({ count: async () => 0 }),
      waitForURL: async () => {},
      evaluate: async () => null,
      on: () => {},
    };

    worker.registerFlowPage(page, {
      role: FLOW_TAB_ROLES.CHARACTER,
      projectId: "proj-202",
    });

    const result = await worker.navigateToCharacterTab("proj-202");
    assert.equal(clickCount, 0, "should NOT click an already-active media filter bar button");
    assert.equal(
      gotoUrl,
      "https://flow.google.com/project/proj-202/character",
      "should fall back to direct goto when button was already active",
    );
    assert.equal(result.success, true);
    assert.equal(result.navigationDiagnostics.clickSource, "media-filter-bar-already-active");
    assert.equal(result.navigationMethod, "direct-route-fallback");
  });

  await t.test("16. sync refreshes the mapped saved Flow character from the newly approved master", async () => {
    const worker = new FlowBrowserWorker();
    const page = {
      isClosed: () => false,
      url: () => "https://flow.google.com/project/proj-refresh/character/flow-char-existing",
    };
    worker.context = {};
    worker.navigateToCharacterTab = async (projectId) => ({
      success: true,
      page,
      url: `https://flow.google.com/project/${projectId}/character`,
    });

    let preparedJob = null;
    worker.prepareJob = async (jobId) => {
      preparedJob = worker.jobs.get(jobId);
      preparedJob.status = "prompt_ready";
      return preparedJob;
    };
    worker.requestGeneration = async (jobId) => {
      const job = worker.jobs.get(jobId);
      job.status = "completed";
      job.googleFlowCharacterId = "flow-char-existing";
      job.googleFlowCharacterUrl =
        "https://flow.google.com/project/proj-refresh/character/flow-char-existing";
      return job;
    };

    const result = await worker.synchronizeCharacter({
      characterId: "studio-char-owl",
      characterName: "उल्लू दादाजी",
      description: "Species: elderly anthropomorphic owl",
      referenceImagePath: "/storage/characters/owl-master-v2.png",
      googleFlowCharacterId: "flow-char-existing",
      googleFlowCharacterUrl:
        "https://flow.google.com/project/proj-refresh/character/flow-char-existing",
      projectUrl: "https://flow.google.com/project/proj-refresh",
      storyId: "story-owl",
      sourceFingerprint: "sha256-new-master",
    });

    assert.equal(result.success, true);
    assert.equal(result.flowCharacterId, "flow-char-existing");
    assert.equal(
      preparedJob.googleFlowCharacterId,
      "flow-char-existing",
      "a changed master must refresh the exact mapped Flow Character ID",
    );
    assert.equal(preparedJob.isMasterReference, true);
    assert.equal(preparedJob.syncOnly, true);
    assert.deepEqual(
      preparedJob.uploadedReferences,
      ["/storage/characters/owl-master-v2.png"],
    );
    assert.match(preparedJob.prompt, /already-saved Google Flow Character/i);
    assert.match(preparedJob.prompt, /newly approved canonical master reference/i);
  });

});
