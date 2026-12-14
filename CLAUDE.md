# InforMed: working notes for Claude Code sessions

Fully automated faceless health channel **InforMed** (handle `@informedlab` / YouTube `@InforMedLab`), currently focused on
the **GLP-1 micro-niche** with a positive, evidence-based framing. Everything runs on **GitHub Actions** in this public
repo; the owner is hands-off and talks to Claude Code (locally or in a cloud session) to change or fix things.

Read first: [docs/BLUEPRINT.md](docs/BLUEPRINT.md) (whole system), [docs/SOCIAL-ACCOUNTS-SETUP.md](docs/SOCIAL-ACCOUNTS-SETUP.md)
(platform connections, secrets), [docs/SETUP.md](docs/SETUP.md), [docs/STYLE.md](docs/STYLE.md). Config: `config/channel.json`.
Agent prompts: `agents/*.md`. State: `data/` (queue per content date in `data/queue/<date>/<id>.json`, usage counters, learnings).

## The goal (owner, 2026-10-20)
Get into the YouTube Partner Program as fast as possible (1,000 subscribers + 4,000 public long-form watch hours in
365 days, or 10M Shorts views in 90 days), then reach **$1,000/day in AdSense**. Ad revenue comes almost entirely from
long-form watch time (Shorts earn a small fraction per view), so long-form retention, watch hours and subscriber growth
are the priorities; Shorts grow the audience and send people to long videos. Pursue it aggressively, but only by means
that keep the channel monetizable: no medical misinformation, misleading clickbait, fake engagement, bought views or
templated/repetitive "inauthentic" content (YouTube's policy), and the fact-check gate stays. Progress is tracked daily
in `data/usage/ypp.json` (Telegram report from `analytics.yml`). Plan: `docs/GROWTH-PLAN.md`. The **Growth Strategist**
(`growth.yml`, weekly + on demand) judges progress, runs experiments and rewrites `data/growth-playbook.md`, which every agent reads.

## Owner's standing rules (always apply)
- **Never handle credentials in forms or chat.** The owner creates keys/apps, accepts terms, approves OAuth and payments.
  Secrets live only in GitHub Actions secrets (and the owner's local `.env`, which is never committed). The repo is public:
  never commit keys, tokens, account IDs that aren't already public, or personal data.
- Ask before: creating keys/apps, accepting terms/OAuth, paying, deleting published posts, or other outward-facing actions
  the owner hasn't asked for.
- **Post for Me:** TikTok only, in the dedicated "InforMed" project. Never touch the owner's other Post for Me projects.
- **YouTube stays on the owner's own Google Cloud app** (not Post for Me).
- **Keep the repo public** (free Actions minutes; Instagram/Threads/TikTok fetch media from public release and `media`
  branch URLs). Making it private needs a migration first (see BLUEPRINT).
- Review is fully automated (`review.mode: "auto"`, Editor-in-Chief agent); the fact-check gate must stay.
- No hashtags on Threads. Long videos 8–15 min; Shorts up to 178 s (YouTube counts up to 3 min as Shorts; Facebook gets ones over 90 s as a regular Page video). One long video and three Shorts per day; carousels only Tue + Fri (owner, 2026-10-28; `cadence.carouselDays`).
- Voice: Google Chirp 3 HD `en-US-Chirp3-HD-Algenib` for everything (fallbacks: ElevenLabs → Chatterbox → Kokoro).
- Prefer free tools; paid services only with the owner's OK. Commit with clear messages; push to `main`.

## Paused formats (owner, 2026-12-01)
The **Flat vector health explainer** format (every Short and long video this pipeline makes) is **paused by the owner**
until they say otherwise. The switch is `paused.formats` in `config/channel.json` (`flat-vector`); planning, replacements,
the publisher and the watchdog all check it through `src/lib/pause.ts`. Carousels are a different format and keep running
on Tue and Fri. An empty production day is expected, not a fault. The pause fails
closed: a Short or long video runs only if its format is in `paused.approvedFormats` (only `flat-space` now) and not in
`paused.formats`; a missing or damaged `paused` block pauses everything, carousels too; and a "carousel"
may only have image slides and Instagram, TikTok, Threads or Facebook carousel posts. Repairs, remakes and trailers
check the pause before they change anything. Only the owner un-pauses `flat-vector`: move the format from `formats` to `approvedFormats`, then release any held items one by one (their YouTube videos are private, with no publish time). Tests: `npx tsx scripts/pause-selftest.ts`
and `npx tsx scripts/pause-e2e.ts` (real commands in a temporary folder, with fake keys and every request blocked).

## Flat space (owner, 2026-12-01)
The owner made **`flat-space`** the primary format for Shorts and long videos. It's in `approvedFormats`, and that's
**only safe because of its posting check**: the label alone posts nothing. This pipeline can't make flat-space items, so
the planner and producer still make only carousels. The rules:
- **Release record** (`src/publish/release.ts`): an item posts only if its `release` names the SHA-256 of the exact video,
  cover and text, and the medical, picture, trust, technical and copy checks are all exactly `PASS` for them. A low score
  never blocks: record it as `FAIL_SCORE_ONLY` with the override date. Only the owner may approve a release, unless
  `flatSpace.automationMayApprove` is exactly `true`, and only the owner may change that. The repo is public, so the
  record holds **hashes, results and dates only**. `npx tsx src/cli.ts release-preview <item.json>` prints the hashes
  and any problems (offline). If you change `buildPost`, the hashes of every waiting item change and block it.
- **Never post twice** (`src/publish/flatSpace.ts`): each post is claimed on `main` (`sending`) before anything is sent,
  with no retries after that. Any error means `unclear`. Never change `sending` or `unclear` back to `pending`. The
  records in `data/ops/flat-space/<date>/<id>/` win over the item's JSON, so never edit or delete them.
- **Covers:** `npx tsx src/cli.ts release-cover <item.json> <cover.jpg>` (`publishCover` in `storage.ts`) puts a checked
  Short's cover on the `media` branch. Use only that, never `gh api`: it checks the record and the bytes, never replaces
  another file, and checks the public commit's name and dates before it's pushed.
- **One slot for every platform**, within 28 days of the item's date. YouTube is uploaded early and scheduled. From the first post on, the slot can't move.
  `publish-now` can't post early. A post more than 6 hours late is never sent.
- **Pulls are for good**, and work from the saved records even if the queue file is missing or damaged. To pull an item, use
  the Telegram button, a `rejected` label, `unschedule_youtube`, or set its `status` to `held`. Wait for the message that
  says its video is private. Don't delete its queue file: if its video is still booked, that pulls it too. Once something has gone out, a hold is a pull. Pausing the format, or changing a check from `PASS`,
  also pulls an item whose YouTube video is still booked. Its YouTube video becomes private (never deleted), and no other
  post can start. To post it after all, make a new item with a new ID. The Editor-in-Chief, `approved` labels, Telegram
  Approve and repair commands can't release or change a flat-space item, and the watchdog only reports on it.
- **AI labels** go on all four platforms. Instagram's is read back before any other platform is sent, and again for 24
  hours until there's an answer. If it's missing, that's saved first, and the platforms not yet sent are stopped for
  good. If it can't be read, the owner is told, and the others still post with their own labels.
  A Short with a Facebook post must be 90 s or less, because Facebook's API for longer videos has no AI label.
- Test: `npx tsx scripts/flat-release-selftest.ts` (20 to 40 minutes; a local git remote, every request faked).

## How things run
- `daily.yml` (02:00 UTC + backups with a duplicate guard): plan → produce Shorts/carousel/long in parallel → finalize
  (release upload, B2 archive, Editor-in-Chief, slots). GitHub's cron often fires hours late; that's expected.
- `publish.yml`: always-on loop (~5.5 h per run, then restarts itself) posting whatever is due, every minute.
- **Ops watchdog** (`src/ops/watchdog.ts`, inside the publish loop, every ~10 min): starts production at 22:05 NY if
  GitHub's cron hasn't, re-runs failed production jobs once, gives transient publish failures a second round, re-uploads
  YouTube videos that never processed, makes overdue scheduled videos public, and **orders a replacement long video**
  (`daily.yml replace_long=true`, up to 3 per day) when the day's long video is dropped, so no day goes without one. Anything else → `ops.yml` (**Ops Engineer**
  agent, `agents/ops-engineer.md`): diagnoses, unblocks, fixes code (typecheck, push to `main`), reports on Telegram.
  Max 4 escalations/day; state in `data/ops/`. Run by hand: `gh workflow run ops.yml -f incident="..."`.
- **First comment on long videos** (owner OK 2026-11-16): once a long video is public, the watchdog posts one top-level
  comment from the channel, a non-health question inviting topic suggestions (fixed list in `src/publish/firstComment.ts`,
  rotated daily; items dated 2026-11-17 on). Recorded in `data/ops/first-comments.json`, never twice, at most 3 tries.
  Pinning is manual in YouTube Studio. **Kill switch:** `youtube.firstComment.enabled: false` in `config/channel.json`,
  or the repo variable `YT_FIRST_COMMENT=off` (Settings, Variables; publish.yml reads it).
- Agents run on the Claude subscription (`CLAUDE_CODE_OAUTH_TOKEN`). Short session limits are waited out. There is **no paid
  API backup** (removed 2026-12-15, owner's rule); the only backup is the private subscription relay. A confirmed limit
  writes a cooldown to the usage ledger and no Claude call starts until its reset (`src/lib/meter.mjs`); each workflow has
  its own share of the 75 daily starts (`config.aiBudget`). Interactive Claude Code work uses the same subscription allowance.
- Telegram bot sends posting reports, failures, daily summary, Editor-in-Chief decisions (veto button).

## Maintenance (works from a phone or a cloud session: everything runs in Actions)
`gh workflow run <file> -f key=value` (or GitHub → Actions → Run workflow):
- `publish.yml`: `item=<date>/<id>` (+ `platforms=`) publish now · `replace_youtube` · `unschedule_youtube` (pulls a flat-space item for good) ·
  `playlist_youtube` · `fix_description` · `inspect_facebook` (space-separated refs) · `repost_facebook`
- `remake.yml`: `item=<date>/<id>` re-voices/re-renders a Short or long video → candidate + contact sheet on Telegram;
  `replace_youtube=true` also swaps the YouTube upload if QA passes.
- `daily.yml`: `test_run=true` (produce, hold everything), `only=long|short|carousel` (re-plans the day!), `date=`,
  `replace_long=true` + `date=` (plan and produce ONE extra long video for that day; the rest of the day is untouched).
- Status: `gh run list --workflow daily.yml`, `gh run view <id> --log-failed`, and the item JSONs in `data/queue/`
  (post `status`, `slot`, `published_at`, `error`). Schedule is in New York time; NZ (owner) = NY + 17 h (NZDT).

## Gotchas
- `data/` is committed by the bots; pull before editing, and expect bot commits in between. **The repo is public, so run
  `export TZ=UTC0` before any git command, including `git pull --rebase`:** a rebase writes new committer dates, so
  checking them earlier isn't enough. Just before every push, check `git log origin/main..HEAD --format='%an %ae %cn %ce %ad %cd' --date=iso`:
  only public names and noreply emails, and every date ending in `+0000`.
- Release assets are shared per day (`content-<date>`): file names must be item-unique (slides are `<id>-slide-NN.jpg`).
- Chirp gets plain text (it spells out CAPS respellings); the pronunciation lexicon is for ElevenLabs/Chatterbox.
- YouTube quota: ~6 uploads/day. Threads tokens last 60 days (renewed daily into B2 by `analytics.yml`).
- Instagram Reels must use the public release URL (`video_url`); binary upload fails.
- HyperFrames: wrap timed images in a full-frame div (an element carrying `class="clip"` + timing gets stretched).
- Local Windows PC only: Python venvs `python/.venv` (Kokoro, ≤3.12) and `python/.venv-cb` (Chatterbox + Whisper);
  TLS inspection needs `pip-system-certs`. Bash heredocs mangle `\b`-style escapes; use Write/Edit or Python files.
