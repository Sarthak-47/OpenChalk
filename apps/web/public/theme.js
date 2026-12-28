// Before the first paint, so a page never flashes in the wrong colours. The choice is made in Settings.
try {
  const theme = JSON.parse(localStorage.getItem("openchalk:theme"));
  if (theme) document.documentElement.dataset.theme = theme;
  if (JSON.parse(localStorage.getItem("openchalk:chats-hidden"))) document.documentElement.dataset.chats = "hidden";
} catch {}
