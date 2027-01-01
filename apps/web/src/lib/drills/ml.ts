import { TEXTBOOK } from "../math/algorithms";
import { group, mean, round, sum, table, type Ask, type Drill } from "./types";

const course = "Machine learning";
type Numbers = [number, string][];

const metrics: Drill = {
  id: "confusion-matrix",
  course,
  title: "Precision, recall and F1",
  about: "Read a confusion matrix, and say why accuracy misleads",
  make(luck, level) {
    const tp = luck.int(20, 90), fn = luck.int(5, 50), fp = luck.int(5, 60), tn = level === 3 ? luck.int(400, 950) : luck.int(30, 150), n = tp + fn + fp + tn, p = tp / (tp + fp), r = tp / (tp + fn), f = (2 * tp) / (2 * tp + fp + fn), acc = (tp + tn) / n;
    if (Math.abs(p - r) < 0.05) return null;
    const pAsk: Ask = { label: "Precision", kind: "number", answer: p, decimals: 3, slips: [[r, "That is recall. Precision looks only at what was called positive."], [tp / n, "Divide by all that was called positive, not by everything."]] };
    const rAsk: Ask = { label: "Recall", kind: "number", answer: r, decimals: 3, slips: [[p, "That is precision. Recall looks only at what really is positive."]] };
    return {
      question: `A classifier is tested on ${group(n)} examples:\n\n${table(["", "Called positive", "Called negative"], [["**Really positive**", tp, fn], ["**Really negative**", fp, tn]])}`,
      asks: [
        ...(level === 1 ? [{ label: "Accuracy", kind: "number" as const, answer: acc, decimals: 3, slips: [[1 - acc, "That is the share of mistakes."]] as Numbers }] : []),
        pAsk,
        rAsk,
        ...(level > 1 ? [{ label: "F1 score", kind: "number" as const, answer: f, decimals: 3, slips: [[(p + r) / 2, "F1 is the harmonic mean of precision and recall, not the plain one."]] as Numbers }] : []),
        ...(level === 3 ? [{ label: "Accuracy of a model that always says negative", kind: "number" as const, answer: (fp + tn) / n, decimals: 3, slips: [[acc, "That is the accuracy of this classifier."]] as Numbers }] : []),
      ],
      idea: "Precision: of those called positive, how many are. Recall: of those that are positive, how many were found.",
      steps: [
        { title: "Name the four cells", explain: `True positives ${tp}, false negatives ${fn}, false positives ${fp}, true negatives ${tn}.` },
        ...(level === 1 ? [{ title: "Accuracy", explain: `$\\dfrac{${tp} + ${tn}}{${n}} = ${round(acc, 4)}$.` }] : []),
        { title: "Precision", explain: `$\\dfrac{${tp}}{${tp} + ${fp}} = ${round(p, 4)}$.` },
        { title: "Recall", explain: `$\\dfrac{${tp}}{${tp} + ${fn}} = ${round(r, 4)}$.` },
        ...(level > 1 ? [{ title: "F1", explain: `$\\dfrac{2 \\cdot ${round(p, 4)} \\cdot ${round(r, 4)}}{${round(p, 4)} + ${round(r, 4)}} = ${round(f, 4)}$.` }] : []),
        ...(level === 3 ? [{ title: "Why accuracy misleads", explain: `Always saying negative is right for ${fp + tn} of ${n}: ${round((fp + tn) / n, 4)}. This classifier has ${round(acc, 4)}. When one class is rare, accuracy says little.` }] : []),
      ],
    };
  },
};

/** In bits. */
export const entropy = (counts: number[]) => counts.reduce((s, c) => (c ? s - (c / sum(counts)) * Math.log2(c / sum(counts)) : s), 0);
const h = (counts: number[]) => `-${counts.map((c) => `\\tfrac{${c}}{${sum(counts)}}\\log_2\\tfrac{${c}}{${sum(counts)}}`).join(" - ")}`;
const hText = (counts: number[]) => (counts.some((c) => c === 0) ? "0, because all are of one class" : `$${h(counts)} = ${round(entropy(counts), 4)}$`);

const gain: Drill = {
  id: "information-gain",
  course,
  title: "Entropy and information gain",
  about: "Which question should a decision tree ask first?",
  make(luck, level) {
    const branches = level === 1 ? 2 : 3, draw = () => Array.from({ length: branches }, () => [luck.int(0, 5), luck.int(0, 5)]), a = draw(), yes = sum(a.map((x) => x[0])), no = sum(a.map((x) => x[1]));
    if (a.some((x) => sum(x) < 2) || !yes || !no) return null;
    const n = yes + no, whole = entropy([yes, no]), after = (s: number[][]) => sum(s.map((x) => (sum(x) / n) * entropy(x))), g = whole - after(a), names = ["low", "middle", "high"].slice(branches === 2 ? 1 : 0);
    if (g < 0.02) return null;
    let b: number[][] | null = null;
    if (level === 3) {
      const y = luck.int(1, yes - 1), m = luck.int(1, no - 1);
      if (yes < 3 || no < 3) return null;
      b = [[y, m], [yes - y, no - m]];
      if (Math.abs(whole - after(b) - g) < 0.02) return null;
    }
    const gb = b ? whole - after(b) : 0;
    const show = (title: string, s: number[][], ns: string[]) => table([title, "Pass", "Fail"], s.map((x, i) => [ns[i], ...x]));
    return {
      question: `A decision tree should tell who passes. It has ${n} examples, ${yes} passed and ${no} failed. Split by attendance:\n\n${show("Attendance", a, names)}${b ? `\n\nSplit by whether they did the homework:\n\n${show("Homework", b, ["yes", "no"])}` : ""}\n\nUse logarithms to the base 2.`,
      asks: [
        { label: "Entropy before the split", kind: "number", answer: whole, decimals: 3, unit: "bits", slips: [[whole * Math.LN2, "Use the logarithm to the base 2."]] },
        { label: "Information gain of attendance", kind: "number", answer: g, decimals: 3, unit: "bits", slips: [[after(a), "That is the entropy that is left. The gain is what it went down by."], [whole - mean(a.map(entropy)), "Weigh each branch by how many examples go into it."]] },
        ...(b ? [{ label: "The tree asks first about", kind: "choice" as const, options: ["attendance", "homework"], answer: g > gb ? "attendance" : "homework" }] : []),
      ],
      idea: "Entropy says how mixed a group is: 0 when all are alike, 1 when two classes are half and half. The gain is the entropy before, minus the weighted entropy of the branches.",
      steps: [
        { title: "Before", explain: `$${h([yes, no])} = ${round(whole, 4)}$ bits.` },
        { title: "Each branch", explain: a.map((x, i) => `- ${names[i]} (${sum(x)}): ${hText(x)}`).join("\n") },
        { title: "Gain", explain: `$${round(whole, 4)} - \\left(${a.map((x) => `\\tfrac{${sum(x)}}{${n}} \\cdot ${round(entropy(x), 4)}`).join(" + ")}\\right) = ${round(g, 4)}$ bits.` },
        ...(b ? [{ title: "The other question", explain: `Homework: ${b.map((x) => hText(x)).join(" and ")}. The gain is $${round(gb, 4)}$ bits. The tree asks about **${g > gb ? "attendance" : "homework"}**, which gains more.` }] : []),
      ],
    };
  },
};

const conv: Drill = {
  id: "convolution-layers",
  course,
  title: "Convolution layers",
  about: "Output size and number of parameters",
  make(luck, level) {
    const size = luck.pick([28, 32, 64, 128, 224]), channels = luck.pick([1, 3, 16, 32]), filters = luck.pick([8, 16, 32, 64]), k = luck.pick([3, 5, 7]), stride = level === 1 ? 1 : luck.int(1, 2), pad = level === 1 ? luck.pick([0, (k - 1) / 2]) : luck.int(0, 3), pool = level === 3;
    const out = Math.floor((size - k + 2 * pad) / stride) + 1, params = filters * (k * k * channels + 1), last = pool ? out >> 1 : out;
    const question = `An input of **${size} × ${size} × ${channels}** goes through a convolution layer with **${filters} filters** of **${k} × ${k}**, stride **${stride}** and padding **${pad}** on every side. Each filter has a bias.${pool ? " A 2 × 2 max pooling with stride 2 comes after it." : ""}`;
    const t = TEXTBOOK.conv.run({ height: size, width: size, channels, filters, kernelHeight: k, kernelWidth: k, stride, padding: pad, biases: true }, question);
    if (!t) return null;
    return {
      question,
      asks: [
        { label: "Width of what the convolution gives", kind: "number", answer: out, slips: [[Math.floor((size - k + pad) / stride) + 1, "Padding is on both sides, so it counts twice."], [out - 1, "Do not forget the + 1: the first position counts as well."]] },
        { label: "Parameters of the layer", kind: "number", answer: params, slips: [[params - filters, "Each filter has one bias as well."], [filters * (k * k + 1), `A filter goes through all ${channels} channels.`], [(k * k * channels + 1), "That is for one filter."]] },
        ...(pool ? [{ label: "Numbers that come out after pooling, all channels together", kind: "number" as const, answer: last * last * filters, slips: [[last * last * channels, "After the convolution there are as many channels as filters."], [out * out * filters, "That is before pooling."]] as Numbers }] : []),
      ],
      idea: "Output = ⌊(input − filter + 2 · padding) / stride⌋ + 1. Each filter reaches through all channels, and the number of filters is the number of channels that come out.",
      steps: [...t.steps, ...(pool ? [{ title: "Pooling", explain: `It halves width and height: ${out} → ${last}, and has no parameters. $${last} \\times ${last} \\times ${filters} = ${group(last * last * filters)}$.` }] : [])],
    };
  },
};

const regression: Drill = {
  id: "gradient-descent",
  course,
  title: "Linear regression",
  about: "One step of gradient descent, or the best line at once",
  make(luck, level) {
    const n = level === 1 ? 2 : level === 2 ? 3 : 5, xs = luck.different(n, 1, level === 3 ? 9 : 5).sort((a, b) => a - b), ys = xs.map((x) => x * luck.int(1, 2) + luck.int(0, 4)), data = table(["x", ...xs.map(String)], [["y", ...ys]]);
    if (level === 3) {
      const sxy = sum(xs.map((x, i) => (x - mean(xs)) * (ys[i] - mean(ys)))), sxx = sum(xs.map((x) => (x - mean(xs)) ** 2)), w = sxy / sxx, b = mean(ys) - w * mean(xs), next = 10;
      if (w < 0.3) return null;
      return {
        question: `Fit the line $y = wx + b$ with the smallest squared error:\n\n${data}`,
        asks: [
          { label: "w", kind: "number", answer: w, decimals: 2, slips: [[sum(xs.map((x, i) => x * ys[i])) / sum(xs.map((x) => x * x)), "That is the best line through the origin. Take the means away first."]] },
          { label: "b", kind: "number", answer: b, decimals: 2 },
          { label: `Prediction for x = ${next}`, kind: "number", answer: w * next + b, decimals: 2 },
        ],
        idea: "The best line goes through the point of the two means. Its slope is how x and y move together, divided by how x moves.",
        steps: [
          { title: "Means", explain: `$\\bar x = ${round(mean(xs), 3)}$, $\\bar y = ${round(mean(ys), 3)}$.` },
          { title: "Slope", explain: `${table(["x − x̄", "y − ȳ", "Product", "(x − x̄)²"], xs.map((x, i) => [round(x - mean(xs), 3), round(ys[i] - mean(ys), 3), round((x - mean(xs)) * (ys[i] - mean(ys)), 3), round((x - mean(xs)) ** 2, 3)]))}\n\n$w = ${round(sxy, 3)} / ${round(sxx, 3)} = ${round(w, 4)}$.` },
          { title: "Intercept", explain: `$b = ${round(mean(ys), 3)} - ${round(w, 4)} \\cdot ${round(mean(xs), 3)} = ${round(b, 4)}$.` },
          { title: "Predict", explain: `$${round(w, 4)} \\cdot ${next} + ${round(b, 4)} = ${round(w * next + b, 3)}$.` },
        ],
      };
    }
    const w = luck.int(0, 2), b = luck.int(0, 1), rate = luck.pick([0.01, 0.05, 0.1]), err = xs.map((x, i) => w * x + b - ys[i]), dw = (2 / n) * sum(err.map((e, i) => e * xs[i])), db = (2 / n) * sum(err), loss = mean(err.map((e) => e * e));
    if (!dw || !db) return null;
    return {
      question: `The line $y = wx + b$ is fitted to these points:\n\n${data}\n\nRight now **w = ${w}** and **b = ${b}**. The loss is the mean squared error, $L = \\frac{1}{n}\\sum (wx + b - y)^2$. Take one step of gradient descent with learning rate **${rate}**.`,
      asks: [
        { label: "Loss before the step", kind: "number", answer: loss, decimals: 2, slips: [[sum(err.map((e) => e * e)), "Divide by the number of points."]] },
        { label: "New w", kind: "number", answer: w - rate * dw, decimals: 3, slips: [[w + rate * dw, "Go against the gradient: take it away."], [w - (rate * dw) / 2, "The derivative of a square brings a factor 2."], [w - rate * dw * n, "The loss is a mean: divide by the number of points."]] },
        { label: "New b", kind: "number", answer: b - rate * db, decimals: 3, slips: [[b + rate * db, "Go against the gradient: take it away."], [b - (rate * db) / 2, "The derivative of a square brings a factor 2."]] },
      ],
      idea: "First the errors. $\\partial L / \\partial w$ is 2 times the mean of error × x, and $\\partial L / \\partial b$ is 2 times the mean error. Then go against both.",
      steps: [
        { title: "Errors", explain: table(["x", "y", "Prediction", "Error"], xs.map((x, i) => [x, ys[i], w * x + b, err[i]])) },
        { title: "Loss", explain: `$L = (${err.map((e) => e * e).join(" + ")}) / ${n} = ${round(loss, 3)}$.` },
        { title: "Gradients", explain: `$\\dfrac{\\partial L}{\\partial w} = \\tfrac{2}{${n}} (${err.map((e, i) => `${e < 0 ? `(${e})` : e} \\cdot ${xs[i]}`).join(" + ")}) = ${round(dw, 4)}$\n\n$\\dfrac{\\partial L}{\\partial b} = \\tfrac{2}{${n}} (${err.map((e) => (e < 0 ? `(${e})` : e)).join(" + ")}) = ${round(db, 4)}$` },
        { title: "One step", explain: `$w = ${w} - ${rate} \\cdot (${round(dw, 4)}) = ${round(w - rate * dw, 4)}$ and $b = ${b} - ${rate} \\cdot (${round(db, 4)}) = ${round(b - rate * db, 4)}$.` },
      ],
    };
  },
};

export const ML = [metrics, gain, regression, conv];
