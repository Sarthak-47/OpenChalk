/**
 * What the tutor does next.
 *
 * Teach first, then ask. When an answer is wrong, help grows one rung at a
 * time: what kind of slip it is, then one step, then the whole solution.
 * Handing over answers at once feels good and leaves students worse off
 * without the tutor (Bastani et al., PNAS 2025), so after a full solution the
 * student always gets a similar one to try.
 */

export const MODES = ["guided", "explain", "quiz"] as const;
export type Mode = (typeof MODES)[number];

/** What the student's message was. */
export const VERDICTS = ["teach", "right", "ahead", "aside", "partly", "wrong", "confused", "hint", "show_me", "next_step", "question", "go_on", "off_topic"] as const;
export type Verdict = (typeof VERDICTS)[number];

export interface TutorState {
  /** Wrong or unfinished tries at the current question. */
  tries: number;
  /** The lesson's steps, once the tutor has planned it, and where it is. */
  plan?: { goal: string; steps: string[] };
  step: number;
  /** The open question, and its answer if the tutor gave one. */
  asked?: string;
  expected?: string;
}

export const FRESH: TutorState = { tries: 0, step: 0 };

const SHOW_ME = /\b(just tell me|give me the (full )?(answer|solution)|what('?s| is) the (final )?answer|solve it|show me (how|the (answer|solution|whole|full))|do it for me)\b|^\s*(please )?show me( please)?[\s.!]*$/i;
const NEXT_STEP = /\b(show|give|tell) me the next step\b|\bnext step\b/i;
const HINT = /\b(hint|clue|help me start|stuck)\b/i;
const CONFUSED = /\b(i('?m| am) (so |totally |a bit )?(lost|confused)|no idea|don'?t (know|get|understand)|didn'?t (get|understand)|idk|makes no sense|explain (that|it|this) again|again,? (please|slower)|too fast|simpler)\b/i;
const TEACH = /\b(teach me|quiz me|test me|start the lesson|explain|let'?s (do|start|learn|move)|new (topic|question|problem)|next (topic|question|problem)|walk me through|worked example|faded example|give me a problem)\b/i;
const GO_ON = /^\s*(ok(ay)?|yes|yep|yeah|sure|got it|go on|go ahead|continue|carry on|next|ready|i('?m| am) ready|understood|makes sense|keep going|great|cool|thanks?|thank you)[\s,.!]*(ok(ay)?|go on|go ahead|continue|next|please|thanks?|got it|makes sense)?[\s.!]*$/i;

/** What can be told from the words alone; null when it takes a judgement. */
export function readPlainly(message: string, state: TutorState): Verdict | null {
  const m = message.trim();
  if (m.length < 200) {
    if (SHOW_ME.test(m)) return "show_me";
    if (NEXT_STEP.test(m)) return "next_step";
    if (HINT.test(m)) return state.asked ? "hint" : "confused";
    if (CONFUSED.test(m)) return "confused";
  }
  if (GO_ON.test(m)) return "go_on";
  if (state.asked && /\b(can|could) you explain this\b/i.test(m)) return "confused";
  if (TEACH.test(m) && !/^(can|could) you explain why\b/i.test(m)) return state.asked && /^explain\b/i.test(m) ? "confused" : "teach";
  // Nothing was asked, so this cannot be an answer.
  if (!state.asked) return "question";
  if (/\?\s*$/.test(m) && /^(why|what|how|when|where|who|which|is|are|can|could|does|do|should|but)\b/i.test(m) && !/=\s*-?\d/.test(m)) return "question";
  return null;
}

const OBJECTS = /\bhow can (?:it|that|this|there)\b|\byou (?:said|wrote|told me|made a mistake|are wrong)\b|\byou'?re wrong\b|\b(?:that|this|it)(?:'s| is)(?: not|n't) (?:right|true|correct)\b|\b(?:that|this|it) (?:can'?t|cannot) be\b|\bare you sure\b|\bi (?:don'?t|do not) (?:think|agree)\b|\bi disagree\b|\bbut (?:the|it|you|that|then|if)\b/i;
/** Said to a student who argues back: a small model otherwise defends its slip, and marks the right answer wrong. */
export const RECHECK = "The student argues against something you said. Do not defend it. First work it out again from the values given, step by step. If the student is right, say \"You are right, I made a mistake\" and give the correct version. Only if your check shows they are wrong, show them the check.";
export const objects = (message: string) => OBJECTS.test(message);

const SIMILAR = "Then give a similar problem with different numbers for the student to try.";

/** Instructions for this one reply. */
export function directive(v: Verdict, s: TutorState, mode: Mode): string {
  const steps = s.plan?.steps ?? [];
  const next = steps[s.step];
  const onward = next
    ? `Teach the next part of the lesson: "${next}". Work a full step with real numbers before asking anything.`
    : steps.length
      ? "The lesson plan is finished. On a clean board, recap the three things to remember, name the common mistake, and ask what to look at next."
      : "Teach the next small idea that follows from it.";
  const end = mode === "explain" ? "Do not quiz the student. End by asking whether to go on." : "End with exactly one small question about what you just showed.";
  switch (v) {
    case "teach":
      return mode === "quiz"
        ? "Quiz mode: do not teach yet. Ask one clear question on the topic, starting easy, and wait for the answer."
        : `Teach this now; the student has not been taught it yet, so do not start with a question. Say what it is and why it matters in one or two sentences, then work the first example step by step with real numbers, explaining why each step is done. ${end}`;
    case "right":
      return `The student's answer is RIGHT. Say so in one short sentence that names what they did. ${mode === "quiz" ? "Then ask the next, slightly harder question." : `${onward} ${end}`}`;
    case "ahead":
      return `The student's number is RIGHT, but it belongs to a later question than the one you asked. Say it is right and name what it is, and show in one line how your question leads to it. They are past the steps up to that value: do not teach them, and never ask for that value or for your open question again. ${mode === "explain" ? end : "Then ask for something new that follows from it, or what happens to it when one given value changes."}`;
    case "aside":
      return `The student gave a value for something you have not asked for yet. Do not call it right or wrong. Say that it is a different quantity and name it, then lead them back to your open question${s.asked ? `: "${s.asked}"` : ""} as the step that will confirm it.`;
    case "go_on":
      return `The student is ready to continue. ${mode === "quiz" ? "Ask the next question." : `${onward} ${end}`}`;
    case "partly":
      return "The student's answer is PARTLY right. Say exactly which part is right, then point at the part that is missing or wrong without giving its value, and ask them to finish it.";
    case "hint":
      return s.tries >= 2
        ? "Do the next single step of the working yourself, then ask the student for the one after it. Do not state the final answer."
        : "Give one hint: which idea or formula to use, and the first move. Do not state the final answer.";
    case "next_step":
      return "Do the next single step of the working and say why it is done, then ask the student for the one after it. Do not state the final answer.";
    case "wrong":
      if (s.tries >= 3) return `The student's answer is wrong and they have tried ${s.tries} times. Kindly show the full solution step by step, pointing out where their way went wrong. ${SIMILAR}`;
      return s.tries === 2
        ? "The student's answer is still WRONG. Say so kindly, do the first step correctly for them, and ask for the next one. Do not state the final answer."
        : "The student's answer is WRONG. Never say it is right. Say kindly that it is not quite right and what kind of slip it looks like, then ask them to try that part again. Do not state the right answer.";
    case "confused":
      return `The student did not follow. Explain the same idea again in a different, simpler way, with an everyday comparison or very small numbers. Do not repeat your earlier sentences. ${mode === "explain" ? end : "End with an easier question."}`;
    case "show_me":
      return `The student wants the full solution. Give it: every step, with the reason for each, and the final answer clearly marked. ${mode === "explain" ? end : SIMILAR}`;
    case "question":
      return `Answer the student's question directly first, with a small example if it helps.${s.asked && mode !== "explain" ? ` Then come back to your open question: "${s.asked}"` : ` ${end}`}`;
    case "off_topic":
      return `Reply to that in one friendly sentence, then bring the student back${s.asked ? ` to your open question: "${s.asked}"` : " to the lesson"}.`;
  }
}

/** Move the lesson on after this message. */
export function advance(s: TutorState, v: Verdict): TutorState {
  switch (v) {
    case "teach":
      return { ...FRESH };
    case "right":
    case "ahead":
    case "go_on":
      return { ...s, tries: 0, step: s.step + 1 };
    case "wrong":
    case "partly":
      return { ...s, tries: s.tries + 1 };
    case "hint":
    case "next_step":
      return { ...s, tries: Math.min(s.tries + 1, 2) };
    case "show_me":
      return { ...s, tries: 0 };
    default:
      return s;
  }
}
