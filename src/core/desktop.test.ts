import { afterEach, describe, expect, it, vi } from "vitest";
import { confirmAction } from "./desktop";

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
