const $ = (id) => document.getElementById(id);
async function show() {
  const problem = await splash.problem();
  $("title").textContent = problem ? "OpenChalk could not start" : "Opening OpenChalk";
  $("text").textContent = problem ?? "Getting your library ready.";
  $("actions").hidden = !problem;
}
$("retry").onclick = async () => { $("actions").hidden = true; $("text").textContent = "Trying again."; await splash.retry(); void show(); };
$("library").onclick = () => splash.openLibrary();
$("quit").onclick = () => splash.quit();
void show();
