/** "npm run pack" makes the installer and the zip. Run "npm run stage" first. */
const all = ["**/*"];

module.exports = {
  appId: "app.openchalk.desktop",
  productName: "OpenChalk",
  directories: { output: "out", buildResources: "assets" },
  files: ["src/**/*", "!src/run_engine.py", "package.json"],
  asar: true,
  npmRebuild: false,
  electronLanguages: ["en-US"],
  // node_modules needs its own entry: the packager leaves it out of a copied folder.
  extraResources: [
    { from: "stage/web/apps", to: "web/apps", filter: all },
    { from: "stage/web/node_modules", to: "web/node_modules", filter: all },
    { from: "stage/python", to: "python", filter: all },
    { from: "../../LICENSE", to: "LICENSE.txt" },
    { from: "../../THIRD_PARTY_NOTICES.md", to: "THIRD_PARTY_NOTICES.md" },
  ],
  electronFuses: {
    runAsNode: false,
    enableNodeOptionsEnvironmentVariable: false,
    enableNodeCliInspectArguments: false,
    enableCookieEncryption: true,
    enableEmbeddedAsarIntegrityValidation: true,
    onlyLoadAppFromAsar: true,
  },
  win: { target: ["nsis", "zip"], icon: "assets/icon.ico", artifactName: "OpenChalk-${version}-win.${ext}" },
  nsis: {
    oneClick: true, // per user, no administrator prompt
    perMachine: false,
    artifactName: "OpenChalk-Setup-${version}.${ext}",
    deleteAppDataOnUninstall: false,
  },
  publish: null,
};
