# The OpenChalk desktop app

A window around the same web app, with everything it needs inside: the web server, and Python with SymPy for the maths checks. Windows for now.

- The library is in `%USERPROFILE%\OpenChalk`, with a copy from each of the last seven days of use under `copies`.
- An API key is encrypted, and Windows holds the key to it for your account.
- The web server and the maths engine answer only the app's own window. Other programs and the network get nothing.
- Closing the app, or killing it, leaves nothing running.
- For models on your own computer it uses [Ollama](https://ollama.com), and Settings helps to install it and pick a model that fits.
- The voice (speaking, listening, recordings into text) is a download in Settings, about 660 MB, kept in `voice` in the library. `voice_pack.json` in the engine lists each file with its hash.

## Build it

On Windows, with Node 24, from the repository's root:

```bash
npm ci
OPENCHALK_STANDALONE=1 npm run build
cd apps/desktop
npm ci
npm run stage      # the built web app, and a Python checked by its hash
npm run pack       # the installer, a zip and the Store package, in out/
npm test           # Ollama, hardware and version checks
npm run test:app   # opens the packaged app and tries everything above
npm run test:voice # downloads the voice for real, then speaks and listens
```

`npm start` opens the app without packaging it. After changing the engine's dependencies, run `node scripts/lock-python.mjs <python.exe>`; for the voice's, `node scripts/lock-voice.mjs`.

The build is not signed, so Windows warns about it on the first start.
