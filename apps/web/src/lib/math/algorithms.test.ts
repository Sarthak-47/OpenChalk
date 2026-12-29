import { describe, expect, it } from "vitest";
import { algorithmFor, inventedNumbers } from "./algorithms";

/** The answer, and whether the input was found in the question. */
const run = (problem: string, input: unknown) => {
  const a = algorithmFor(problem)!;
  return a.run(a.schema.parse(input), problem)!;
};

describe("textbook algorithms", () => {
  const graph = "Undirected weighted graph: A-B 4, A-C 2, C-B 1, B-D 5, C-D 8, C-E 10, D-E 2. Run Dijkstra from A and give the shortest path to E.";
  const edges = [["A", "B", 4], ["A", "C", 2], ["C", "B", 1], ["B", "D", 5], ["C", "D", 8], ["C", "E", 10], ["D", "E", 2]].map(([from, to, weight]) => ({ from, to, weight }));
  it("finds shortest paths", () => {
    const t = run(graph, { directed: false, edges, source: "A", target: "E" });
    expect(t.answer).toContain("A → C → B → D → E** with length **10**");
    expect(t.answer).toContain("A = 0, B = 3, C = 2, D = 8, E = 10");
    expect(t.sure).toBe(true);
  });
  it("is not sure of an edge the question does not have", () => {
    expect(run(graph, { directed: false, edges: [{ ...edges[0], weight: 8 }, ...edges.slice(1)], source: "A", target: "E" }).sure).toBe(false);
    expect(run(graph.replace("C-B 1,", "C-B 10,"), { directed: false, edges, source: "A", target: "E" }).sure).toBe(false);
  });
  it("counts page faults", () => {
    const refs = [7, 0, 1, 2, 0, 3, 0, 4, 2, 3, 0, 3, 2];
    const ask = (p: string) => `With 3 frames and ${p} replacement, how many page faults does the reference string ${refs.join(",")} cause?`;
    expect(run(ask("LRU"), { policy: "LRU", frames: 3, references: refs })).toMatchObject({ sure: true, answer: expect.stringContaining("**9 page faults**") });
    expect(run(ask("FIFO"), { policy: "FIFO", frames: 3, references: refs }).answer).toContain("**10 page faults**");
    expect(run(ask("optimal"), { policy: "OPT", frames: 3, references: refs }).answer).toContain("**7 page faults**");
    expect(run(ask("LRU"), { policy: "LRU", frames: 3, references: refs.slice(1).concat(9) }).sure).toBe(false);
  });
  it("schedules processes", () => {
    const processes = [["P1", 0, 5], ["P2", 1, 3], ["P3", 2, 1]].map(([name, arrival, burst]) => ({ name, arrival, burst, priority: 0 }));
    const go = (policy: string, words: string) => run(`${words}. P1 arrives at 0 with burst 5, P2 at 1 with burst 3, P3 at 2 with burst 1.`, { policy, quantum: policy === "RR" ? 2 : 0, lowIsUrgent: true, processes }).answer;
    expect(go("RR", "Round robin with quantum 2")).toContain("P1 = 9, P2 = 8, P3 = 5. **Average waiting time 3.333**");
    expect(go("FCFS", "First come first served")).toContain("P1 = 5, P2 = 8, P3 = 9");
    expect(go("SJF", "Shortest job first")).toContain("P1 = 5, P2 = 9, P3 = 6");
    expect(go("SRTF", "Shortest remaining time first")).toContain("P1 = 9, P2 = 5, P3 = 3");
  });
  it("compares two words", () => {
    expect(run("Find the edit distance between INTENTION and EXECUTION.", { a: "INTENTION", b: "EXECUTION" }).answer).toContain("**5**");
    expect(run("Find the longest common subsequence of ABCBDAB and BDCABA.", { a: "ABCBDAB", b: "BDCABA" }).answer).toContain("length **4**");
    expect(run("Find the edit distance between CAT and CUT, where replace costs 2.", { a: "CAT", b: "CUT" }).sure).toBe(false);
  });
  it("packs a knapsack", () => {
    const items = [[1, 1], [3, 4], [4, 5], [5, 7]].map(([weight, value]) => ({ weight, value }));
    expect(run("0/1 knapsack with capacity 7, weights [1,3,4,5] and values [1,4,5,7].", { capacity: 7, items }).answer).toContain("**9**, with item 2 (weight 3, value 4) and item 3 (weight 4, value 5)");
  });
  it("finds candidate keys and the normal form", () => {
    const fd = (t: string) => t.split(",").map((d) => ({ left: [...d.split(">")[0]], right: [...d.split(">")[1]] }));
    const q = (list: string) => `R(A,B,C,D,E) has functional dependencies ${list.replace(/>/g, "->")}. Find the candidate keys and normal form.`;
    const go = (attributes: string, list: string) => run(q(list), { attributes: [...attributes], dependencies: fd(list) });
    expect(go("ABCDE", "A>B,BC>E,ED>A")).toMatchObject({ sure: true, answer: expect.stringMatching(/\*\*ACD, BCD, CDE\*\*.*\*\*3NF\*\*/) });
    expect(go("ABCD", "A>B,B>C,A>D").answer).toMatch(/\*\*A\*\*.*\*\*2NF\*\*/);
    expect(go("ABCD", "AB>C,A>D").answer).toMatch(/\*\*AB\*\*.*\*\*1NF\*\*/);
    expect(go("ABC", "A>BC").answer).toContain("**BCNF**");
  });
  it("works out a CRC", () => {
    const t = run("Find the CRC bits for the data 1101011011 with generator 10011.", { data: "1101011011", generator: "10011" });
    expect(t).toMatchObject({ sure: true, answer: expect.stringContaining("**1110**") });
    expect(run("Find the CRC for 1101011011 with x^4 + x + 1.", { data: "1101011011", generator: "10011" }).sure).toBe(true);
  });
  it("divides an address block", () => {
    const hosts = [500, 200, 100, 50].map((h) => ({ name: "", hosts: h }));
    const t = run("You have 172.16.0.0/20. Using VLSM, allocate subnets for 500, 200, 100 and 50 hosts.", { network: "172.16.0.0/20", hosts });
    expect(t.sure).toBe(true);
    for (const n of ["172.16.0.0/23", "172.16.2.0/24", "172.16.3.0/25", "172.16.3.128/26"]) expect(t.answer).toContain(n);
    expect(algorithmFor("Use VLSM on 10.0.0.0/30 for 500 hosts")!.run({ network: "10.0.0.0/30", hosts: hosts.slice(0, 1) }, "")).toBeNull();
  });
  it("leaves other questions alone", () => {
    for (const q of ["Why does Dijkstra fail with negative edges like A-B -4?", "Write an LRU page replacement simulator for 3 frames", "Compare FIFO and LRU for page faults on 1,2,3,4,1,2", "Solve the fractional knapsack with capacity 50, weights 10, 20, 30", "Find the current through 4 ohm at 12 V"]) expect(algorithmFor(q), q).toBeNull();
  });
});

describe("networks of both kinds", () => {
  const reno = "TCP Reno starts with cwnd = 1 MSS and ssthresh = 16 MSS. Three duplicate ACKs arrive in round 9 and a timeout happens in round 12. Ignoring the temporary inflation in fast recovery (cwnd becomes ssthresh after three duplicate ACKs), give cwnd for each round from 1 to 16.";
  const input = { variant: "Reno", cwnd: 1, ssthresh: 16, rounds: 16, losses: [{ round: 9, kind: "three duplicate ACKs" }, { round: 12, kind: "timeout" }] };
  it("follows the congestion window", () => {
    const t = run(reno, input);
    expect(t.answer).toContain("1, 2, 4, 8, 16, 17, 18, 19, 20, 10, 11, 12, 1, 2, 4, 6");
    expect(t.sure).toBe(true);
    expect(run(reno.replace("Reno", "Tahoe"), { ...input, variant: "Tahoe" }).answer).toContain("19, 20, 1, 2, 4, 1, 2, 3, 4");
  });
  it("is not sure of a loss in the wrong round, or one left out", () => {
    expect(run(reno, { ...input, losses: [input.losses[0], { round: 13, kind: "timeout" }] }).sure).toBe(false);
    expect(run(reno, { ...input, losses: [input.losses[0]] }).sure).toBe(false);
  });

  const layer = "A 224x224x3 image goes through a convolution with 64 filters of size 7x7, stride 2, padding 3, with biases. Find the output shape and the number of parameters.";
  const size = { height: 224, width: 224, channels: 3, filters: 64, kernelHeight: 7, kernelWidth: 7, stride: 2, padding: 3, biases: true };
  it("sizes a convolution", () => {
    expect(run(layer, size)).toMatchObject({ sure: true, answer: "Output shape **112 × 112 × 64**, with **9472 parameters**." });
    expect(run(layer, { ...size, stride: 1 }).sure).toBe(false);
    const small = "The input of a conv layer is 32x32x3. It has 32 kernels, each 5x5, no padding, stride 1. What is the output size, and how many parameters without biases?";
    const plain = algorithmFor(small)!;
    expect(plain.run(plain.read!(small), small)).toMatchObject({ sure: true, answer: "Output shape **28 × 28 × 32**, with **2400 parameters**." });
    expect(algorithmFor(`${layer} It is followed by 2x2 max pooling.`)).toBeNull();
  });

  const net = "A 2-2-1 network has sigmoid activations everywhere and no biases. Input x = [1, 2], target t = 1. Hidden weights W = [[0.1, 0.2],[0.3, 0.4]] (row i feeds hidden unit i), output weights v = [0.5, 0.6]. Loss L = (y - t)^2 / 2. Do one forward and backward pass and give y, dL/dv and dL/dW.";
  const weights = {
    input: [1, 2], target: [1], loss: "(y-t)^2/2", learningRate: 0,
    layers: [{ name: "W", weights: [[0.1, 0.2], [0.3, 0.4]], biases: [], activation: "sigmoid" }, { name: "v", weights: [[0.5, 0.6]], biases: [], activation: "sigmoid" }],
  };
  it("goes forward and backward", () => {
    const t = run(net, weights);
    for (const part of ["0.6817", "-0.043", "-0.05183", "-0.008117", "-0.01623", "-0.007766", "-0.01553"]) expect(t.answer).toContain(part);
    expect(t.sure).toBe(true);
    expect(run(net, { ...weights, layers: weights.layers.map((l) => ({ ...l, biases: l.weights.map(() => 0) })) })).toEqual(t);
  });
  it("agrees with a gradient taken by small steps, biases and all", () => {
    const words = "One forward and backward pass with tanh and a linear output. x = 0.5, 1.5, t = 0.2, W = 0.3 0.7 0.9 0.4, biases 0.1 0.6, v = 1.1 0.8, bias 0.25. L = (y-t)^2";
    const go = (w: number, b: number) =>
      run(words, { input: [0.5, 1.5], target: [0.2], loss: "(y-t)^2", learningRate: 0, layers: [{ name: "W", weights: [[0.3, w], [0.9, 0.4]], biases: [b, 0.6], activation: "tanh" }, { name: "v", weights: [[1.1, 0.8]], biases: [0.25], activation: "linear" }] });
    const loss = (w: number, b: number) => {
      const [h1, h2] = [Math.tanh(0.15 + 1.5 * w + b), Math.tanh(0.45 + 0.6 + 0.6)];
      return (1.1 * h1 + 0.8 * h2 + 0.25 - 0.2) ** 2;
    };
    const slope = (f: (e: number) => number) => String(Number(((f(1e-5) - f(-1e-5)) / 2e-5).toPrecision(4)));
    expect(go(0.7, 0.1).answer).toContain(slope((e) => loss(0.7 + e, 0.1)));
    expect(go(0.7, 0.1).answer).toContain(slope((e) => loss(0.7, 0.1 + e)));
  });
  it("is not sure when rows and columns could be swapped, or a number was misread", () => {
    expect(run(net.replace("(row i feeds hidden unit i)", ""), weights).sure).toBe(false);
    expect(run(net, { ...weights, input: [1, 3] }).sure).toBe(false);
    expect(run(net, { ...weights, input: [2, 1] }).sure).toBe(false);
    expect(run(net.replace("0.5, 0.6", "0.5, -0.6"), weights).sure).toBe(false);
    expect(run(net, { ...weights, target: [-1] })).toMatchObject({ sure: true, answer: expect.stringContaining("0.6817") });
    expect(inventedNumbers({ height: 112, stride: 2 }, layer)).toEqual([112]);
    expect(inventedNumbers({ target: [-1] }, net)).toEqual([-1]);
    expect(run(net, { ...weights, loss: "(y-t)^2" }).sure).toBe(false);
  });
});
