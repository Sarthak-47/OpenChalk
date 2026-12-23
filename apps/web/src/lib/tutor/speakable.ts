/**
 * Maths as a teacher would say it. A voice reads "x^2" as "x caret two" and
 * LaTeX as noise, so anything written that slipped into speech becomes words.
 */

const GREEK = "alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi pi rho sigma tau phi chi psi omega".split(" ");
const GREEK_CHARS: Record<string, string> = { α: "alpha", β: "beta", γ: "gamma", δ: "delta", ε: "epsilon", ϵ: "epsilon", η: "eta", θ: "theta", λ: "lambda", μ: "mu", ν: "nu", π: "pi", ρ: "rho", σ: "sigma", τ: "tau", φ: "phi", χ: "chi", ψ: "psi", ω: "omega", Δ: "delta", Σ: "sigma", Φ: "phi", Θ: "theta", Λ: "lambda" };
const UNITS: [RegExp, string][] = [
  [/(\d)\s*kΩ/g, "$1 kilo-ohms"],
  [/(\d)\s*MΩ/g, "$1 mega-ohms"],
  [/(\d)\s*Ω/g, "$1 ohms"],
  [/(\d)\s*mA\b/g, "$1 milliamps"],
  [/(\d)\s*(?:µ|μ)A\b/g, "$1 microamps"],
  [/(\d)\s*mV\b/g, "$1 millivolts"],
  [/(\d)\s*kN\b/g, "$1 kilonewtons"],
  [/(\d)\s*mW\b/g, "$1 milliwatts"],
  [/(\d)\s*kW\b/g, "$1 kilowatts"],
  [/(\d)\s*V\b/g, "$1 volts"],
  [/(\d)\s*A\b/g, "$1 amps"],
  [/(\d)\s*W\b/g, "$1 watts"],
  [/(\d)\s*N\b/g, "$1 newtons"],
  [/(\d)\s*m\/s(?:\^2|²)/g, "$1 metres per second squared"],
  [/(\d)\s*m\/s\b/g, "$1 metres per second"],
  [/(\d)\s*°C/g, "$1 degrees Celsius"],
  [/(\d)\s*°/g, "$1 degrees"],
];

export function speakable(text: string): string {
  let s = text;
  for (const [re, to] of UNITS) s = s.replace(re, to);
  for (let i = 0; i < 4; i++)
    s = s
      .replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, " $1 over $2 ")
      .replace(/\\sqrt\s*\{([^{}]*)\}/g, " the square root of $1 ")
      .replace(/\\(?:text|mathrm|mathbf|operatorname|hat|bar|vec|boldsymbol)\s*\{([^{}]*)\}/g, " $1 ");
  s = s
    .replace(/√\s*\(?([\w.]+)\)?/g, " the square root of $1 ")
    .replace(/\\(?:sum)(?:_\{?[^{}\s]*\}?)?(?:\^\{?[^{}\s]*\}?)?/g, " the sum of ")
    .replace(/\\int(?:_\{?([^{}\s^]*)\}?)?(?:\^\{?([^{}\s]*)\}?)?/g, (_, a?: string, b?: string) => (a && b ? ` the integral from ${a} to ${b} of ` : " the integral of "))
    .replace(/\\partial/g, " partial ")
    .replace(/\\nabla|∇/g, " the gradient of ")
    .replace(/\\infty|∞/g, " infinity ")
    .replace(/\\(?:cdot|times)|[×·]/g, " times ")
    .replace(/\\div|÷/g, " divided by ")
    .replace(/\\pm|±/g, " plus or minus ")
    .replace(/\\(?:approx|simeq)|≈/g, " is about ")
    .replace(/\\neq?\b|≠/g, " is not equal to ")
    .replace(/\\leq?\b|≤|<=/g, " is at most ")
    .replace(/\\geq?\b|≥|>=/g, " is at least ")
    .replace(/\\(?:right|to)arrow|\\to\b|→|->/g, " goes to ")
    .replace(new RegExp(`\\\\(?:var)?(${GREEK.join("|")})\\b`, "gi"), " $1 ")
    .replace(/\\(?:left|right|quad|qquad|displaystyle|,|;|!)/g, " ")
    .replace(/\\([a-zA-Z]+)/g, " $1 ")
    .replace(/[α-ωΑ-Ωϵ]/g, (c) => (GREEK_CHARS[c] ? ` ${GREEK_CHARS[c]} ` : c))
    .replace(/\^\{?\s*T\s*\}?(?![a-z])/g, " transpose ")
    .replace(/\^\{?\s*-1\s*\}?/g, " inverse ")
    .replace(/\^\{?\s*2\s*\}?(?!\d)|²/g, " squared ")
    .replace(/\^\{?\s*3\s*\}?(?!\d)|³/g, " cubed ")
    .replace(/\^\{([^{}]*)\}|\^\(([^()]*)\)|\^(-?\w+)/g, (_, a?: string, b?: string, c?: string) => ` to the power ${a ?? b ?? c} `)
    .replace(/_\{([^{}]*)\}/g, " $1 ")
    .replace(/(\b[A-Za-z]{1,8})_(\w+)/g, "$1 $2")
    .replace(/(?<=[\w)]\s*)=(?=\s*[-\w(√])/g, " equals ")
    .replace(/(?<=[\d)A-Za-z]) ?\+ ?(?=[\w(])/g, " plus ")
    .replace(/(?<=[\d)A-Za-z]) - (?=[\w(])/g, " minus ")
    .replace(/(^|[\s(])[-−](?=\d)/g, "$1minus ")
    .replace(/(?<=\d) ?\* ?(?=\d)/g, " times ")
    .replace(/(?<=\d)\/(?=\d)/g, " over ")
    .replace(/(\d)\s*%/g, "$1 percent")
    .replace(/[$*#`{}\\|]/g, " ");
  return s.replace(/\s+([,.;:?!])/g, "$1").replace(/\s+/g, " ").trim();
}
