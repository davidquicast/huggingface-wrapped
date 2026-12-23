# Contributing

```bash
pnpm install
cp .env.example .env     # nothing is required to run the tests
pnpm dev:preview         # http://localhost:7860, preview any public account, never writes to the wall
```

Before opening a pull request run `pnpm typecheck && pnpm test && pnpm build`.

A few rules keep the app honest and light:

- **Numbers are never written by the model.** Every figure and date comes from the Hub and is computed in `src/domain`. Only activity dated in 2026 (UTC) counts for the year.
- **The slide is a fixed 9:16 stage.** Size everything in `--u` (1% of its width). Test with a very long name, a very large number and an almost empty account.
- **At rest, nothing moves.** No endless animations, no blur filters, no permanent 3D layers. Entrances and transitions end, and then the page stops asking for frames.
- Respect `prefers-reduced-motion`.
