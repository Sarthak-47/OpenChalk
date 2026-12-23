import { describe, expect, it, vi } from "vitest";
import { fetchLink, isPrivate } from "./address";

describe("links", () => {
  it("knows private addresses", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "192.168.0.4", "172.20.1.1", "169.254.169.254", "0.0.0.0", "::1", "fe80::1", "fd00::2", "::ffff:127.0.0.1"]) expect(isPrivate(ip), ip).toBe(true);
    for (const ip of ["8.8.8.8", "172.32.0.1", "192.169.0.1", "2606:4700::1111"]) expect(isPrivate(ip), ip).toBe(false);
  });
  it("follows redirects on the open web, but not into this computer", async () => {
    const inside = async (u: URL) => u.hostname === "localhost";
    const to = (location: string) => new Response(null, { status: 302, headers: { location } });
    const good = vi.fn().mockResolvedValueOnce(to("/b")).mockResolvedValueOnce(new Response("ok"));
    expect(await (await fetchLink("https://a.example/a", {}, inside, good)).text()).toBe("ok");
    expect(good.mock.calls[1][0]).toBe("https://a.example/b");
    await expect(fetchLink("https://a.example/a", {}, inside, vi.fn().mockResolvedValue(to("http://localhost:11434/")))).rejects.toThrow(/does not open/);
    await expect(fetchLink("http://localhost/x", {}, inside, vi.fn())).rejects.toThrow(/this computer/);
  });
});
