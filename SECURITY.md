# Security

## Reporting a problem

Please report security problems privately through **Security → Report a vulnerability** on the GitHub repository, not in a public issue. Say what you did, what happened, and which version or commit you used.

## How OpenChalk protects you

- **This computer only.** OpenChalk has no login. It listens on `127.0.0.1` and refuses requests whose address is not this computer, or that another website sent. The Python engine does the same. `OPENCHALK_ALLOWED_HOSTS` adds names for people who run it behind their own login; do not put it on the open internet without one.
- **Your library** is an SQLite file in `apps/web/data`. API keys are stored there too, unencrypted, so treat that folder as private. In the Windows app the library is in `%USERPROFILE%\OpenChalk`, and keys are encrypted for your Windows account. A saved key is not sent to a different address if the provider or URL is changed.
- **The Windows app** answers only its own window: every request needs a secret made at each start. Its pages have no access to files or programs beyond a short list of actions, and the camera, location and notifications are refused.
- **The website** has no server. The library and any key are in your browser's storage for that address, unencrypted, so do not use it on a shared computer, and only use a copy hosted by someone you trust. Its pages may run no scripts from elsewhere.
- **Text from your sources is not trusted.** Links and HTML in it are cleaned, and pages may not load images or scripts from other sites. Links you add cannot redirect into your own network.
- **Python on the Code pages** runs in WebAssembly inside a worker of its own, whoever wrote it. It has no way to the page, the network, your library or your files, and a program that runs too long is stopped.
- **Maths from the model is not run as Python.** The engine accepts a fixed list of functions and runs in a separate process with a time limit.
