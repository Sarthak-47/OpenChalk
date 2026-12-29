import { describe, expect, it } from "vitest";
import { algorithmFor } from "./algorithms";

const run = (problem: string, input: unknown) => {
  const a = algorithmFor(problem);
  if (!a) throw new Error("not recognised");
  return a.run(a.schema.parse(input), problem);
};

const URLS = "A URL shortener gets 100 million new links a month with a read to write ratio of 100:1. Each record is 500 bytes and is kept for 5 years. Estimate writes per second, reads per second and total storage. Use a 30-day month.";
const base = { users: 0, usersScale: "one", writes: 100, writesScale: "million", per: "month", reads: 100, readsAre: "reads for each write", readsScale: "one", size: 500, sizeUnit: "bytes", keep: 5, keepUnit: "year", copies: 1, peak: 0 };

describe("traffic and storage", () => {
  it("works out the URL shortener", () => {
    const t = run(URLS, base)!;
    expect(t.answer).toBe("writes: **38.58 per second**\n\nreads: **3858 per second**\n\nstorage: **3 TB**");
    expect(t.sure).toBe(true);
  });
  it("is not sure when something was misread", () => {
    for (const wrong of [{ writes: 5, keep: 100 }, { writesScale: "thousand" }, { sizeUnit: "KB" }, { keepUnit: "month" }, { per: "day" }, { copies: 3 }, { size: 100 }]) expect(run(URLS, { ...base, ...wrong })?.sure ?? false).toBe(false);
    expect(run(`${URLS} The team has 20 people.`, base)!.sure).toBe(false);
  });
  it("counts for each user, with copies and a peak", () => {
    const p = "A photo app has 10 million daily active users. Each user uploads 2 photos per day and views 50 photos per day. A photo is 200 KB, kept for 1 year with 3 copies. Peak traffic is 4 times the average. Find uploads per second, reads per second and storage.";
    const t = run(p, { ...base, users: 10, usersScale: "million", writes: 2, writesScale: "one", per: "day", reads: 50, readsAre: "reads by each user in that time", size: 200, sizeUnit: "KB", keep: 1, copies: 3, peak: 4 })!;
    // 2e7 / 86400, 5e8 / 86400, 2e7 * 365 * 2e5 * 3
    for (const part of ["231.5 per second", "5787 per second", "925.9 writes and 23150 reads", "4.38 PB"]) expect(t.answer).toContain(part);
    expect(t.sure).toBe(true);
  });
  it("leaves out what it cannot do", () => {
    expect(run(URLS, { ...base, size: 0 })).toBeNull();
    expect(algorithmFor(`${URLS} How many servers are needed?`)).toBeNull();
    expect(algorithmFor("Design a URL shortener with 100 million writes per month and 500 bytes each. Explain the storage.")).toBeNull();
    expect(algorithmFor("A pump moves 200 litres per second into storage tanks. Find the time to fill 5 of them.")).toBeNull();
  });
});

const LB = "A request passes through a load balancer with 99.9% availability and then a service with two independent replicas, each 99% available, where one is enough. Find the overall availability and the downtime per 365-day year.";
const lb = { groups: [{ name: "load balancer", members: [99.9], needed: 1 }, { name: "service", members: [99, 99], needed: 1 }] };

describe("availability", () => {
  it("multiplies the chain and gives the downtime with its unit", () => {
    const t = run(LB, lb)!;
    expect(t.answer).toBe("overall availability: **99.89001%** (0.9989001)\n\ndowntime: **9.635 hours per year** (578.1 minutes)");
    expect(t.sure).toBe(true);
  });
  it("is not sure when a part was left out or copies were guessed", () => {
    expect(run(LB, { groups: [lb.groups[1]] })!.sure).toBe(false);
    expect(run(LB, { groups: [lb.groups[0], { ...lb.groups[1], members: [99] }] })!.sure).toBe(false);
    expect(run(LB, { groups: [lb.groups[0], { ...lb.groups[1], members: [99, 99, 99] }] })!.sure).toBe(false);
  });
  it("counts k of n", () => {
    const p = "A cluster has 3 nodes, each 95% available, and needs at least 2 of them. What is the availability of the cluster and its downtime per 30-day month?";
    const t = run(p, { groups: [{ name: "cluster", members: [95, 95, 95], needed: 2 }] })!;
    // 3 * 0.95^2 * 0.05 + 0.95^3 = 0.99275; 0.00725 * 720 h = 5.22 h
    expect(t.answer).toContain("0.99275");
    expect(t.answer).toContain("5.22 hours per month");
    expect(t.sure).toBe(true);
  });
  it("leaves repair times and open questions alone", () => {
    expect(algorithmFor("Two servers in parallel have an MTBF of 1000 h and an MTTR of 2 h. Find the availability.")).toBeNull();
    expect(algorithmFor("How many replicas of 99% are needed for an overall availability of 99.999%?")).toBeNull();
  });
});
