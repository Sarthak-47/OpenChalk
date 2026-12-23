import { describe, expect, it } from "vitest";
import { refusal } from "./guard";

const h = (o: Record<string, string>) => new Headers(o);

describe("who may use the app", () => {
  it("answers this computer only", () => {
    expect(refusal("GET", h({ host: "localhost:3000" }))).toBeNull();
    expect(refusal("GET", h({ host: "[::1]:3000" }))).toBeNull();
    for (const host of ["evil.example:3000", "192.168.1.5:3000", "localhost.evil.com", ""]) expect(refusal("GET", h({ host })), host).toBeTruthy();
  });
  it("lets only its own pages change things", () => {
    const host = "localhost:3000";
    expect(refusal("POST", h({ host, origin: "http://localhost:3000", "sec-fetch-site": "same-origin" }))).toBeNull();
    expect(refusal("POST", h({ host }))).toBeNull(); // curl and scripts on this computer
    expect(refusal("POST", h({ host, origin: "https://evil.example" }))).toBeTruthy();
    expect(refusal("POST", h({ host, origin: "null" }))).toBeTruthy();
    expect(refusal("POST", h({ host, "sec-fetch-site": "cross-site" }))).toBeTruthy();
  });
});
