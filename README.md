# Avabi QR Code Generator

A QR code generator. Type a URL or any text and the code updates immediately. Adjust colors, module and corner shapes, error correction, and an optional center logo, then download a PNG.

Built with Grok.

![Avabi QR studio showing a code for https://example.com](docs/screenshot.png)

## Run

```bash
npm install
npm run dev
```

Open [http://localhost:8080](http://localhost:8080).

## Build

```bash
npm run build
npm run preview
```

## Environment

Copy `.env.example` to `.env` if you need to set local variables. None are required to run the QR generator.

`GROK_AUTH_CLIENT_SECRET` is only used for Grok live-preview / federated sign-in. Leave it empty or unset to disable that sign-in. The app does not ship a fallback secret.

## License

MIT. See [LICENSE](LICENSE).
