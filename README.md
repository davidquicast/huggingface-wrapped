# Hugging Face Wrapped 2026 (unofficial)

> [!IMPORTANT]
> **This is a personal project for the community. It is not affiliated with, sponsored or endorsed by Hugging Face.**
>
> The Hugging Face name, logo and Huggy belong to Hugging Face.

![Hugging Face Wrapped 2026: your year on the Hub, unwrapped](public/images/og.png)

Your year on the Hugging Face Hub as a short animated story: what you built, what you loved, when you work, who you worked with, and the Huggy that matches your year. It ends with a card to share: post it with **#HFWrapped2026** so others can find it.

- **Personal Wrapped.** Sign in with Hugging Face. You can only open your own.
- **Organization Wrapped.** Any signed-in person can open an organization's year. It uses public data only.
- **Community wall.** Every Wrapped adds its card to a wall that signed-in people can browse.
- **Hub Twin.** The person on the Hub whose 2026 looks most like yours. Twins come in pairs: once somebody is your twin, you are theirs when they arrive.

Every number and every date comes from the Hub, and only activity from 2026 counts. A small open model on Hugging Face Inference Providers writes the short notes around them. It never produces figures, and a built-in writer takes over when inference is unavailable.

## How it works

```text
Browser ──> Next.js server (Docker Space) ──> Hub API            public activity of the year
                    │                    ├──> Inference Providers  the short notes
                    │                    └──> the app's dataset    share cards of the wall, twins
                    └── encrypted session, kept only while the page is open, tokens stay on the server
```

Next.js 16, React 19, TypeScript, Tailwind CSS 4, GSAP, resvg and the Web Audio API. Everything runs on Hugging Face: a Docker Space, a dataset of its own to keep the share cards, and Inference Providers.

```text
src/
  app/              Pages and API routes
  application/      Use cases: generate a Wrapped, find a twin
  domain/           Pure logic: analytics, story, Huggy catalog, twin, records
  infrastructure/   Hub client, sign-in, inference, dataset, rendering, cache
  components/       App shell, story player, slides, UI primitives
  design/           Tokens, share card, official Hub icons
  lib/              Music, motion policy, browser API client
tests/              Unit, integration and end-to-end tests
deploy/space/       Card of the Hugging Face Space
scripts/            Dataset setup, maintenance and deployment
```

## Your data

- **Only public information is read**: public models, datasets, Spaces, likes, papers and profile. The app cannot see private repositories, and never asks for access to them.
- **Signing in only tells the app who you are.** It asks for the `openid` and `profile` permissions, which cannot read or change your repositories.
- **What is kept** is your share card and a summary of the public activity behind it, the lines written for you and your Hub Twin, in the app's own dataset. Never your password, email or access tokens.
- **What others see** on the wall is only the card and the username, and only when they are signed in. The dataset itself is not public.
- **To remove a card**, open a [discussion on the Space](https://huggingface.co/spaces/hf-wrapped/2026/discussions) from the account on the card, or from a member of the organization.

## Run it

```bash
pnpm install
cp .env.example .env
pnpm dev:preview    # http://localhost:7860, preview any public account
pnpm typecheck && pnpm test && pnpm build
```

`.env.example` explains every variable. The ones that matter in production:

| Variable | Purpose |
| --- | --- |
| `HF_TOKEN` | Saves the share cards in the app's own dataset. It needs access to that dataset and nothing else |
| `HF_TOKEN2` | Runs the text model on Inference Providers |
| `HF_INFERENCE_BILL_TO` | Organization billed for inference. Without it the built-in writer is used |
| `HF_PUBLIC_READ_TOKEN` | Fine-grained token with no permission selected, for public reads: it raises the Hub rate limit |
| `WRAPPED_DATASET_ID` | The app's own dataset, created with `scripts/setup-dataset.ts` |
| `SESSION_SECRET` | Session encryption key, 32 characters or more |

## Deploy to a Space

```bash
SPACE_ID=<owner>/<space> pnpm deploy:space             # dry run
SPACE_ID=<owner>/<space> pnpm deploy:space --confirm   # upload
```

Only committed files are uploaded, and `deploy/space/README.md` becomes the Space card. Set the variables above as Space secrets, and leave `WRAPPED_PREVIEW` unset. Pushes to `main` deploy on their own when the GitHub repository has the `SPACE_ID` variable and the `HF_DEPLOY_TOKEN` secret. `hf_oauth: true` provides the sign-in credentials.

## Licence

Code under [Apache 2.0](LICENSE). The Hugging Face brand, the Huggy character, the fonts and GSAP have their own terms, listed in [NOTICE](NOTICE).
