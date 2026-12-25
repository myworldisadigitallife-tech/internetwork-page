# Internetwork

## Run locally

This site is static HTML and does not need a build step or package installation.
From the project directory, start Python's local web server:

```sh
python3 -m http.server 8000
```

Open [http://localhost:8000](http://localhost:8000) in your browser. Stop the
server with `Ctrl+C` in the terminal.

The contact form submits to `/api/contact`, which is handled by the deployed
Cloudflare Worker. A basic local static server does not run that Worker, so the
site can be previewed locally but contact form submissions will not work there.
