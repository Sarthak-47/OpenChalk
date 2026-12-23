# Security

## Reporting a problem

Please report security problems privately through **Security → Report a vulnerability** on the GitHub repository, not in a public issue. Say what you did, what happened, and which version or commit you used.

## How OpenChalk protects you

- **This computer only.** OpenChalk has no login. It listens on `127.0.0.1` and refuses requests whose address is not this computer, or that another website sent. The Python engine does the same. `OPENCHALK_ALLOWED_HOSTS` adds names for people who run it behind their own login; do not put it on the open internet without one.
- **Your library** is an SQLite file in `apps/web/data`. API keys are stored there too, unencrypted, so treat that folder as private. A saved key is not sent to a different address if the provider or URL is changed.
- **Text from your sources is not trusted.** Links and HTML in it are cleaned, and pages may not load images or scripts from other sites. Links you add cannot redirect into your own network.
- **Maths from the model is not run as Python.** The engine accepts a fixed list of functions and runs in a separate process with a time limit.
