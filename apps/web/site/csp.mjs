/** What the website may load and where it may send anything. It goes into index.html, so it holds on any host. */
const AI = ["https://api.openai.com", "https://api.anthropic.com", "https://api.groq.com", "https://openrouter.ai"];

export const csp = (also = []) =>
  [
    "default-src 'none'",
    "script-src 'self' 'wasm-unsafe-eval'",
    "style-src 'self'",
    "style-src-attr 'unsafe-inline'", // KaTeX places symbols with style attributes
    "img-src 'self' data: blob:",
    "media-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src ${["'self'", "blob:", ...AI, ...also].join(" ")}`,
    "worker-src 'self'",
    "manifest-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
    "object-src 'none'",
  ].join("; ");
