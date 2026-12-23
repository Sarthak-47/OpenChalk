/** "npm run pack" makes the installer, the zip and the Microsoft Store package. Run "npm run stage" first. */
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
  win: { target: ["nsis", "zip", "appx"], icon: "assets/icon.ico", artifactName: "OpenChalk-${version}-win.${ext}" },
  nsis: {
    oneClick: true, // per user, no administrator prompt
    perMachine: false,
    artifactName: "OpenChalk-Setup-${version}.${ext}",
    deleteAppDataOnUninstall: false,
  },
  appx: {
    // Replace the first two with the values Partner Center shows after the name is reserved.
    identityName: "00000.OpenChalk",
    publisher: "CN=00000000-0000-0000-0000-000000000000",
    publisherDisplayName: "OpenChalk",
    applicationId: "OpenChalk",
    backgroundColor: "#17382f",
    languages: ["en-US"],
    minVersion: "10.0.19045.0",
    maxVersionTested: "10.0.26100.0",
    capabilities: ["runFullTrust", "microphone"],
    artifactName: "OpenChalk-${version}.${ext}",
  },
  publish: null,
};
