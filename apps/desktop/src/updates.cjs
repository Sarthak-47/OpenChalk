// While releases are unsigned the app only says that a new version exists; the student downloads it from the releases page.
const REPO = process.env.OPENCHALK_UPDATE_API || "https://api.github.com/repos/Sarthak-47/OpenChalk/releases/latest";
const parts = (v) => v.replace(/^v/, "").split("-")[0].split(".").map(Number);
function newer(a, b) {
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
}
async function checkForUpdate(current) {
  try {
    const res = await fetch(REPO, { headers: { accept: "application/vnd.github+json", "user-agent": "openchalk-desktop" }, signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null; // 404: no release yet. 403: rate limit.
    const r = await res.json();
    if (r.draft || r.prerelease || !newer(r.tag_name, current)) return null;
    return { version: r.tag_name.replace(/^v/, ""), url: r.html_url, notes: String(r.body ?? "").slice(0, 2000) };
  } catch {
    return null;
  }
}
module.exports = { checkForUpdate, newer };
