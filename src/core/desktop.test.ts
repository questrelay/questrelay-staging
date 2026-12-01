import { afterEach, describe, expect, it, vi } from "vitest";
import { confirmAction, pickTextFile } from "./desktop";

afterEach(() => vi.unstubAllGlobals());

describe("confirmation before discarding work", () => {
  it.each([false, true])("waits for the desktop dialog's %s answer", async (answer) => {
    let reply!: (value: boolean) => void;
    const pending = new Promise<boolean>((resolve) => { reply = resolve; });
    vi.stubGlobal("window", { confirm: () => pending });
    const discard = vi.fn();
    const action = confirmAction("Discard?").then(ok => { if (ok) discard(); });
    await Promise.resolve();
    expect(discard).not.toHaveBeenCalled();
    reply(answer);
    await action;
    expect(discard).toHaveBeenCalledTimes(answer ? 1 : 0);
  });

  it("also accepts the browser's synchronous answer", async () => {
    vi.stubGlobal("window", { confirm: () => true });
    await expect(confirmAction("Discard?")).resolves.toBe(true);
  });

  it("keeps the work when the native dialog fails", async () => {
    vi.stubGlobal("window", { confirm: () => Promise.reject(new Error("Window closed")) });
    await expect(confirmAction("Discard?")).resolves.toBe(false);
  });
});

describe("choosing a guide or backup in the browser", () => {
  function choose(files: { text(): Promise<string> }[], event: "change" | "cancel") {
    const input = {
      files, onchange: undefined as (() => void) | undefined, oncancel: undefined as (() => void) | undefined,
      click() {
        const listener = event === "cancel" ? this.oncancel : this.onchange;
        expect(listener).toBeTypeOf("function");
        listener!();
      },
    };
    vi.stubGlobal("document", { createElement: () => input });
    return pickTextFile([{ name: "Guide", extensions: ["json"] }]);
  }

  it("settles when the native picker is dismissed", async () => {
    await expect(choose([], "cancel")).resolves.toBeNull();
  });

  it("returns empty text for a selected empty file and reports read errors", async () => {
    await expect(choose([{ text: async () => "" }], "change")).resolves.toBe("");
    await expect(choose([{ text: async () => { throw new Error("Could not read file"); } }], "change")).rejects.toThrow("Could not read file");
  });
});
