// Paths and names in one place. Environment overrides exist for tests and for people who need another port.
const path = require("node:path");
const os = require("node:os");

// Below 49152, so Windows never hands it out as a temporary port. Changing it loses each student's
// localStorage and unsent recordings, because the browser files those under http://127.0.0.1:<port>.
const PORT = Number(process.env.OPENCHALK_PORT) || 47615;
// Visible, outside OneDrive's Documents (syncing a live SQLite file can damage it), and outside AppData
// (which an MSIX uninstall deletes).
const HOME = process.env.OPENCHALK_HOME || path.join(os.homedir(), "OpenChalk");

module.exports = {
  PORT,
  HOME,
  ORIGIN: `http://127.0.0.1:${PORT}`,
  ENGINE_PORT: Number(process.env.OPENCHALK_ENGINE_PORT) || 0, // 0: any free port
  SECRET_HEADER: "x-openchalk-launch",
};
