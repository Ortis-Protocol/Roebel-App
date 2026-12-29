import type { RecordEvent } from "@ortis-protocol/record-client";
import { describe, expect, it } from "vitest";
import { grantStatus, PICKUP_SECONDS } from "../src/lib/grantStatus";
import { event, grant, newKey } from "./helpers";

describe("grantStatus", () => {
  const app = newKey();
  const member = newKey();
  const stranger = newKey();
  const at = 1_800_000_000;
  const later = at + PICKUP_SECONDS;
  const window = { from: at - 60, until: at + 90_000, createdAt: at };
  const active = grant(member.secret, app.pub, window);
  const address = `32120:${member.pub}:${app.pub}`;
  // A node that ignores filters, so the function has to check what comes back.
  const status = (events: RecordEvent[], now = later) => grantStatus(async () => events, member.pub, app.pub, at, now);

  it("is pending until the node has had time to pick it up", async () => {
    expect(await status([active], at + 10)).toBe("pending");
    expect(await status([], at + 10)).toBe("pending");
  });
  it("is active afterwards", async () => expect(await status([active])).toBe("active"));
  it("is unknown when the node does not have it", async () => expect(await status([])).toBe("unknown"));
  it("sees a stop", async () =>
    expect(await status([active, grant(member.secret, app.pub, { ...window, ended: at + 5, createdAt: at + 5 })])).toBe("stopped"));
  it("sees a removal, even right after connecting", async () =>
    expect(await status([event(member.secret, 5, at + 5, [["a", address]])], at + 10)).toBe("removed"));
  it("ignores a removal someone else signed", async () =>
    expect(await status([active, event(stranger.secret, 5, at + 5, [["a", address]])])).toBe("active"));
  it("ignores the removal of another app", async () =>
    expect(await status([active, event(member.secret, 5, at + 5, [["a", `32120:${member.pub}:${stranger.pub}`]])])).toBe("active"));
});
