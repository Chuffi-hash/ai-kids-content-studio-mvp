import test from "node:test";
import assert from "node:assert/strict";
import { FlowBrowserWorker } from "../src/flow-browser.mjs";

function createEditor({ text = "", partialFills = 0 } = {}) {
  const state = { text, fills: 0, clears: 0 };
  const locator = {
    waitFor: async () => {},
    isEnabled: async () => true,
    focus: async () => {},
    innerText: async () => state.text,
    fill: async (value) => {
      state.fills += 1;
      state.text = state.fills <= partialFills ? `${value} leftover` : value;
    },
  };
  const page = {
    keyboard: {
      press: async (key) => {
        if (key === "Backspace") {
          state.clears += 1;
          state.text = "";
        }
      },
      insertText: async (value) => locator.fill(value),
    },
  };
  return { state, locator, page };
}

const worker = () => Object.create(FlowBrowserWorker.prototype);

test("a prompt that is already correct is not typed again", async () => {
  const { state, locator, page } = createEditor({ text: "Walk  pose\n\n3/6" });
  await worker().fillFlowPrompt(page, locator, "Walk pose 3/6");
  assert.equal(state.fills, 0);
});

test("leftover text is cleared before typing", async () => {
  const { state, locator, page } = createEditor({ text: "old prompt passes beside" });
  await worker().fillFlowPrompt(page, locator, "new prompt");
  assert.equal(state.text, "new prompt");
  assert.equal(state.clears, 1);
});

test("a partly replaced prompt is cleared and retried", async () => {
  const { state, locator, page } = createEditor({ partialFills: 1 });
  await worker().fillFlowPrompt(page, locator, "new prompt");
  assert.equal(state.text, "new prompt");
  assert.equal(state.fills, 2);
});

test("a prompt that never matches fails and says where it differs", async () => {
  const { locator, page } = createEditor({ partialFills: 99 });
  await assert.rejects(worker().fillFlowPrompt(page, locator, "new prompt"), {
    code: "FLOW_PROMPT_VERIFICATION_FAILED",
    message: /first difference at 10: " leftover"/,
  });
});

for (const [type, input, method] of [
  ["character", { characterId: "c1", characterName: "Meera", prompt: "p" }, "submitCharacterPrompt"],
  ["background", { targetType: "background", sceneId: "s1", prompt: "p" }, "submitAgentPrompt"],
]) {
  test(`a ${type} job that cannot be sent fails and unlocks its tab`, async () => {
    const instance = new FlowBrowserWorker({});
    const job = instance.createJob(input);
    job.status = "prompt_ready";
    instance.setActiveJob(job, type);
    instance.resolveJobPage = async () => ({ isClosed: () => false });
    instance.detectInterfaceMode = async () => "agent";
    instance[method] = async () => {
      throw new Error("send failed");
    };
    await assert.rejects(
      instance.requestGeneration(job.id, { confirmGenerate: true, referenceConfirmed: true }),
      /send failed/,
    );
    assert.equal(job.status, "failed");
    assert.equal(instance.activeJobsByRole.get(type) || null, null);
  });
}
