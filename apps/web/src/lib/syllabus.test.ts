import { describe, expect, it } from "vitest";
import { insertCards, listCards } from "./cards";
import { addSource, createStudySet, getStudySet, openDb } from "./db";
import { about, saveSyllabus, syllabusFor, tickTopic } from "./syllabus";
import { readSyllabus, writeSyllabus } from "./syllabus-text";
import { todayFor } from "./today";

const PRINTED = `EE201 NETWORK THEORY   L-T-P 3-1-0
Course Objectives: To introduce students to circuits, signals and systems.
UNIT – I  DC Circuits (8 Hours): Introduction, Ohm's law, Kirchhoff's laws; mesh and nodal analy-
sis, star–delta transformation. Thevenin's and Norton's theorems
UNIT – II  (10 hrs)
Transient Response
First order RC and RL circuits (natural, forced), time constant, second order circuits
UNIT-III AC Circuits [9L] Phasors, impedance, resonance, power factor
Text Books:
1. Hayt, Kemmerly, Engineering Circuit Analysis
Course Outcomes: Unit tests, analysis, design`;

/** The layouts other universities use, and GATE's own. */
const PRINTED_ELSEWHERE = {
anna: `CS3301 DATA STRUCTURES L T P C 3 0 0 3
COURSE OBJECTIVES:
• To understand the concepts of ADTs
UNIT I LISTS 9
Abstract Data Types (ADTs) – List ADT – Array-based implementation – Linked list implementation –
Singly linked lists – Circularly linked lists – Doubly-linked lists – Applications of lists – Polynomial
ADT – Radix Sort – Multilists.
UNIT II STACKS AND QUEUES 9
Stack ADT – Operations – Applications – Balancing Symbols – Evaluating arithmetic expressions-
Infix to Postfix conversion – Function Calls – Queue ADT – Operations – Circular Queue – DeQueue –
Applications of Queues.
TOTAL: 45 PERIODS
COURSE OUTCOMES:
CO1: Define linear and non-linear data structures.
TEXT BOOKS
1. Mark Allen Weiss, Data Structures`,
vtu: `Module-1
Introduction to Operating Systems, System structures: What operating systems do; Computer System organization; Computer System architecture; Operating System structure; Distributed system.
RBT: L1, L2, L3   10 Hours
Module-2
Multi-threaded Programming: Overview; Multithreading models; Thread Libraries; Threading issues. Process Scheduling: Basic concepts; Scheduling Criteria; Scheduling Algorithms.
Textbook 1: Chapter 4, 5
10 Hours`,
gate: `Section 1: Engineering Mathematics
Discrete Mathematics: Propositional and first order logic. Sets, relations, functions, partial orders and lattices. Monoids, Groups. Graphs: connectivity, matching, coloring.
Linear Algebra: Matrices, determinants, system of linear equations, eigenvalues and eigenvectors, LU decomposition.
Section 2: Digital Logic
Boolean algebra. Combinational and sequential circuits. Minimization. Number representations and computer arithmetic (fixed and floating point).`,
aktu: `Unit | Topic | Proposed Lecture
I | Introduction: Overview of DBMS, Data models vs. schemas, E.F. Codd's rules, ER model | 08
II | Relational algebra, tuple calculus, SQL: DDL, DML, joins | 08`,
pdf: `UNIT-I Fluid Properties: Density, viscosity, surface tension, Newton's law of viscosity. Manometers. UNIT-II Kinematics: Streamlines, continuity equation (1-D and 3-D), stream function. UNIT-III Bernoulli's equation and applications, venturimeter, orifice meter, pitot tube. Text Books: 1. R.K. Bansal`,
num: `1. Semiconductors: intrinsic and extrinsic, doping, mobility
2. PN junction: depletion width, I-V curve
3. BJT: biasing, small-signal model`,
};

describe("reading a syllabus", () => {
  it("finds units, hours and topics as universities print them", () => {
    expect(readSyllabus(PRINTED)).toEqual([
      { title: "Unit 1: DC Circuits", hours: 8, topics: ["Ohm's law", "Kirchhoff's laws", "mesh and nodal analysis", "star–delta transformation", "Thevenin's and Norton's theorems"] },
      { title: "Unit 2: Transient Response", hours: 10, topics: ["First order RC and RL circuits (natural, forced)", "time constant", "second order circuits"] },
      { title: "Unit 3: AC Circuits", hours: 9, topics: ["Phasors", "impedance", "resonance", "power factor"] },
    ]);
  });
  it("reads bullets, modules, text from a PDF that ran together, and a bare list", () => {
    expect(readSyllabus("Module 1: Trees\n• Binary trees, traversal\n• AVL trees\nModule 2: Graphs\n- BFS and DFS\n- Shortest paths")).toEqual([
      { title: "Unit 1: Trees", topics: ["Binary trees", "traversal", "AVL trees"] },
      { title: "Unit 2: Graphs", topics: ["BFS and DFS", "Shortest paths"] },
    ]);
    expect(readSyllabus("UNIT I: Stacks: push, pop, infix to postfix. UNIT II: Queues: circular queue, deque. REFERENCES").map((u) => [u.title, u.topics.length])).toEqual([["Unit 1: Stacks", 3], ["Unit 2: Queues", 2]]);
    expect(readSyllabus("sorting\nsearching\nhashing, collisions")).toEqual([{ title: "Topics", topics: ["sorting", "searching", "hashing", "collisions"] }]);
    expect(readSyllabus("UNIT 1 Sorting\nQuick sort\nAnalysis of\nmerge sort\nHeap sort")[0].topics).toEqual(["Quick sort", "Analysis of merge sort", "Heap sort"]);
    expect(readSyllabus("   \n ")).toEqual([]);
  });
  it("reads other universities' layouts: dashes, hours on their own line, tables, text run together, numbered lists", () => {
    const read = Object.fromEntries(Object.entries(PRINTED_ELSEWHERE).map(([k, v]) => [k, readSyllabus(v)]));
    const heads = (k: keyof typeof PRINTED_ELSEWHERE) => read[k].map((u) => [u.title, u.hours, u.topics.length]);
    expect(heads("anna")).toEqual([["Unit 1: LISTS", 9, 11], ["Unit 2: STACKS AND QUEUES", 9, 9]]);
    expect(read.anna[0].topics).toContain("Polynomial ADT");
    expect(heads("vtu")).toEqual([["Unit 1", 10, 6], ["Unit 2", undefined, 7]]);
    expect(heads("gate")).toEqual([["Unit 1: Engineering Mathematics", undefined, 15], ["Unit 2: Digital Logic", undefined, 4]]);
    expect(heads("aktu")).toEqual([["Unit 1: Introduction", 8, 4], ["Unit 2", 8, 5]]);
    expect(heads("pdf")).toEqual([["Unit 1: Fluid Properties", undefined, 5], ["Unit 2: Kinematics", undefined, 3], ["Unit 3", undefined, 4]]);
    expect(heads("num").map(([t]) => t)).toEqual(["Unit 1: Semiconductors", "Unit 2: PN junction", "Unit 3: BJT"]);
  });
  it("comes back the same after being written out", () => {
    const units = readSyllabus(PRINTED);
    expect(readSyllabus(writeSyllabus(units))).toEqual(units);
  });
});

describe("a syllabus next to the material", () => {
  function library() {
    const db = openDb(":memory:");
    const { id } = createStudySet(db, "Circuits");
    addSource(db, id, "text", "Lecture 1", [
      { locator: "p. 1", text: "Kirchhoff's current law says charge is conserved at a node. This law holds for every node." },
      { locator: "p. 2", text: "At resonance the impedance of a series circuit is smallest." },
    ]);
    addSource(db, id, "text", "Syllabus", [{ locator: "p. 1", text: PRINTED }]);
    addSource(db, id, "text", "End semester examination 2024", [{ locator: "p. 1", text: "Time: 3 hours. Maximum marks: 70. Q1. Define power factor. [5 marks] Q2. Explain the time constant. [5 marks]" }]);
    saveSyllabus(db, id, PRINTED);
    const state = () => Object.fromEntries(syllabusFor(db, id).flatMap((u) => u.topics.map((t) => [t.topic, t.state])));
    return { db, id, state };
  }

  it("matches by the words that name the topic", () => {
    const has = (topic: string, text: string) => about(topic)(new Set(text.toLowerCase().split(" "))) > 0;
    expect([has("resonance", "at resonanc now"), has("power factor", "the power is"), has("power factor", "power factor")]).toEqual([false, false, true]);
  });

  it("knows what is there and what is not, and is not fooled by the syllabus or a past paper", () => {
    const { state } = library();
    expect(state()).toMatchObject({ "Kirchhoff's laws": "material", resonance: "material", impedance: "material", "power factor": "none", "time constant": "none", Phasors: "none" });
  });

  it("follows the flashcards, and a tick by hand wins", () => {
    const { db, id, state } = library();
    insertCards(db, id, [{ kind: "basic", front: "What happens at resonance?", back: "The impedance is smallest", tag: "Resonance", status: "active" }]);
    expect(state().resonance).toBe("learning");
    expect([tickTopic(db, id, "Phasors", true), tickTopic(db, id, "no such topic", true)]).toEqual([true, false]);
    expect(state().Phasors).toBe("known");
    // Kept when the syllabus is corrected, gone with its topic.
    saveSyllabus(db, id, PRINTED.replace("impedance, ", ""));
    expect(state().Phasors).toBe("known");
    saveSyllabus(db, id, "UNIT 1: Tuning: resonance, Q factor");
    expect(Object.keys(state())).toEqual(["resonance", "Q factor"]);
  });

  it("puts what has not been started into the daily plan, unless it is missing from the material", () => {
    const { db, id } = library();
    const topics = () => todayFor(db, getStudySet(db, id)!, new Date(2027, 0, 5)).tasks.map((t) => t.topic).filter(Boolean);
    expect(topics()).toContain("Kirchhoff's laws");
    tickTopic(db, id, "Kirchhoff's laws", true);
    expect(topics()).not.toContain("Kirchhoff's laws");
    expect(listCards(db, id)).toHaveLength(0);
  });
});
