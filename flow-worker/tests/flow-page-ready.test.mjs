import test from "node:test";
import assert from "node:assert/strict";
import { FlowBrowserWorker, gotoFlowPage } from "../src/flow-browser.mjs";

const EDITOR_URL = "https://flow.google.com/project/p1/character/c1";
const FAST = { timeoutMs: 400, stableMs: 30, pollIntervalMs: 5 };
const worker = () => Object.create(FlowBrowserWorker.prototype);

const ready = {
  flowPageState: true,
  path: "/project/p1/character/c1",
  documentReady: true,
  loadingPage: false,
  rootPresent: true,
  labels: ["what do you want to change?"],
  mainImageReady: true,
  pendingImages: 0,
  imageSources: "master|frame-1",
};
// The order recorded on the live page: right address, then the wrong box, then the editor.
const empty = { ...ready, rootPresent: false, labels: [], mainImageReady: false, imageSources: "" };
const temporaryBox = { ...empty, labels: ["describe your character…"] };

function pageWith(states) {
  let index = 0;
  return {
    url: () => EDITOR_URL,
    isClosed: () => false,
    seen: () => index,
    evaluate: async () => {
      const state = states[Math.min(index, states.length - 1)];
      index += 1;
      if (state === "navigating") throw new Error("Execution context was destroyed");
      return state;
    },
  };
}

test("waits through navigation, the empty page and the temporary box", async () => {
  const states = ["navigating", empty, temporaryBox, temporaryBox, ready];
  const page = pageWith(states);
  const result = await worker().waitForFlowPageReady(page, "character-editor", { ...FAST, expectedUrl: EDITOR_URL });
  assert.equal(result.ready, true);
  assert.ok(page.seen() > states.length);
});

for (const [name, state, message] of [
  ["the temporary new-character box", temporaryBox, /flow-character-edit-page/],
  ["another character's page", { ...ready, path: "/project/p1/character/other" }, /now at .*other/],
  ["a page with only the wrong box", { ...ready, labels: ["describe your character…"] }, /describe your character/],
  ["pictures that are still loading", { ...ready, pendingImages: 2 }, /2 picture/],
]) {
  test(`never reports ready for ${name}`, async () => {
    await assert.rejects(
      worker().waitForFlowPageReady(pageWith([state]), "character-editor", { ...FAST, expectedUrl: EDITOR_URL }),
      (error) => error.code === "FLOW_PAGE_NOT_READY" && message.test(error.message),
    );
  });
}

test("waits until late history pictures have appeared", async () => {
  const late = { ...ready, imageSources: "master|frame-1|frame-2" };
  const page = pageWith([ready, ready, late]);
  await worker().waitForFlowPageReady(page, "character-editor", { ...FAST, expectedUrl: EDITOR_URL });
  assert.ok(page.seen() > 3);
});

test("a background page is ready only with its own prompt box", async () => {
  const project = { ...ready, path: "/project/p1", labels: ["what do you want to create?"] };
  assert.equal((await worker().waitForFlowPageReady(pageWith([project]), "project", FAST)).ready, true);
  await assert.rejects(worker().waitForFlowPageReady(pageWith([{ ...project, labels: [] }]), "project", FAST), {
    code: "FLOW_PAGE_NOT_READY",
  });
});

test("the edit prompt finder rejects a box labelled for a new character", async () => {
  const box = {
    isVisible: async () => true,
    isEnabled: async () => true,
    getAttribute: async (name) => (name === "aria-label" ? "Describe your character…" : null),
  };
  const page = {
    url: () => EDITOR_URL,
    isClosed: () => false,
    locator: () => ({ count: async () => 1, nth: () => box }),
  };
  await assert.rejects(worker().findCharacterEditorPromptEditor(page, { timeoutMs: 30, pollIntervalMs: 5 }), {
    code: "FLOW_CHARACTER_EDITOR_PROMPT_NOT_FOUND",
  });
});

test("returns to the page when Flow briefly shows its signed-out page", async () => {
  const page = pageWith([ready]);
  let current = "https://flow.google.com/about?returnUrl=%2Fproject%2Fp1";
  const visits = [];
  page.url = () => current;
  page.goto = async (url) => {
    visits.push(url);
    current = url;
  };
  const result = await worker().ensureFlowPageReady(page, "character-editor", EDITOR_URL, { ...FAST, retryDelayMs: 1 });
  assert.equal(result.ready, true);
  assert.deepEqual(visits, [EDITOR_URL]);
});

test("says signed out when Flow keeps showing its public page", async () => {
  const page = pageWith([ready]);
  page.url = () => "https://flow.google.com/about";
  page.goto = async () => {};
  await assert.rejects(
    worker().ensureFlowPageReady(page, "character-editor", EDITOR_URL, { ...FAST, retryDelayMs: 1 }),
    { code: "FLOW_SIGNED_OUT" },
  );
});

test("reloads the editor when the tab was left on Create body", async () => {
  const body = { ...ready, labels: ["describe body and outfit…"], mainImageReady: false };
  const page = pageWith([body]);
  const visits = [];
  page.goto = async (url) => {
    visits.push(url);
    page.evaluate = async () => ready;
  };
  const result = await worker().ensureFlowPageReady(page, "character-editor", EDITOR_URL, { ...FAST, retryDelayMs: 1 });
  assert.equal(result.ready, true);
  assert.deepEqual(visits, [EDITOR_URL]);
});

test("stops after three tries when the page never becomes ready", async () => {
  const page = pageWith([temporaryBox]);
  let visits = 0;
  page.goto = async () => {
    visits += 1;
  };
  await assert.rejects(
    worker().ensureFlowPageReady(page, "character-editor", EDITOR_URL, { ...FAST, timeoutMs: 60, retryDelayMs: 1 }),
    { code: "FLOW_PAGE_NOT_READY" },
  );
  assert.equal(visits, 2);
});

test("tries again when another navigation cancels this one, but not for other errors", async () => {
  let calls = 0;
  const page = {
    goto: async () => {
      calls += 1;
      if (calls === 1) throw new Error("page.goto: net::ERR_ABORTED at " + EDITOR_URL);
    },
  };
  await gotoFlowPage(page, EDITOR_URL, {}, 1);
  assert.equal(calls, 2);

  calls = 0;
  const offline = {
    goto: async () => {
      calls += 1;
      throw new Error("net::ERR_INTERNET_DISCONNECTED");
    },
  };
  await assert.rejects(gotoFlowPage(offline, EDITOR_URL, {}, 1), /DISCONNECTED/);
  assert.equal(calls, 1);
});
