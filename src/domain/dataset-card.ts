/**
 * README.md of the app's own dataset, uploaded by scripts/setup-dataset.ts. The dataset is the app's single database: only the app's
 * server reads it (server token) and serves cards/data through its API.
 */
export const DATASET_CARD_V2 = `---
pretty_name: Hugging Face Wrapped 2026: app database
tags:
  - hf-wrapped
configs:
  - config_name: default
    data_files:
      - split: users
        path: users/**
      - split: organizations
        path: organizations/**
  - config_name: records
    data_files:
      - split: users
        path: records/users.jsonl
      - split: organizations
        path: records/organizations.jsonl
---

# Hugging Face Wrapped 2026: app database

Where the HF Wrapped 2026 app keeps the share cards and the public numbers
behind them. Only the app's server reads it, and the app shows the community
wall and the Hub Twin from it. Keep this repo closed: people browse the wall in
the app.

Who is in it: everyone who generated a Wrapped (publishing to the wall is part
of the app's Terms). What is in it: values derived from **public** Hub data the
app reads anonymously. Never read or stored: private repositories, e-mails, tokens,
time-zone names, anything typed by the user.

## Layout

| Path | What | Written |
| --- | --- | --- |
| \`users/images/<handle>.png\` | Latest share card (1080×1350) | every generation (overwrite) |
| \`users/metadata.jsonl\` | Wall membership \`{"file_name","username"}\`, newest first | every generation |
| \`records/users/<handle>.json\` | Latest full record v2 (source of truth) | every generation (overwrite) |
| \`records/users.jsonl\` | All latest v2 records, one per line, newest first | with the card; past 400 rows at most every 10 minutes (derived from the record files) |
| \`history/users/<handle>.jsonl\` | One compact line per generation (≤ 200, oldest dropped) | every generation (append, idempotent per run_id) |
| same under \`organizations/\`, \`records/organizations*\`, \`history/organizations/\` | | |

Writes are queued in the server and committed in batches: one commit carries up
to 28 subjects, at most about 80 commits per hour, each naming its parent commit.
All files of a subject change in the same commit. Once a folder nears the Hub's
limit of 10,000 files, new subjects go to sub-folders (\`images/<2 hex>/<handle>.png\`,
same for records/ and history/); \`file_name\` in \`metadata.jsonl\` says which.
Handles in file names are lower-cased; every character outside \`[a-z0-9._-]\` becomes \`_\`.
A row in \`records/*.jsonl\` counts only while the handle is in \`metadata.jsonl\`.

## Record v2 (\`schema: "hf-wrapped-2026/record@2"\`)

| Field | Type | Notes |
| --- | --- | --- |
| record_version | int | 2. Rows without it are v1 (\`metadata.jsonl\`). |
| handle, subject_type | string | \`user\` or \`organization\` |
| run_id | uuid | One per generation (= history run_id) |
| generated_at, recorded_at, as_of | ISO-8601 | |
| year, is_interim | int, bool | \`is_interim\` before 2027-01-01 |
| versions.{app,record,schema,analytics,template,ai,taste} | string/int | |
| card.{split,file_name} | string | |
| persona.{huggy_id,huggy_name,tier,archetype_title,archetype_emblem,narrative_source} | string? | \`huggy_name\` is the official persona; \`archetype_title\` is the AI nickname ("your vibe") |
| badges | string[] | Unlocked Huggy ids (sorted) |
| profile.{join_year,is_pro,followers,org_members} | int?/bool? | Public profile facts |
| profile.lifetime.{models,datasets,spaces,papers} | int | |
| stats.created / stats.maintained .{models,datasets,spaces,total} | int | 2026 |
| stats.likes_given | int? | null for organizations |
| stats.likes_received, likes_received_new_repos | int | Current likes (snapshot) |
| stats.downloads_30d, downloads_30d_new_repos | int | Rolling 30-day downloads |
| stats.papers, collections | int, int? | |
| stats.active_months, busiest_month, peak_hour, weekend_share_pct, chronotype | | Peak hour in the subject's local time |
| stats.hour_histogram[24], month_histogram[12] | int[] | |
| social | struct? | posts_written, articles, reactions_given, upvotes_given.{paper,article,collection}, collections_touched, community_score, orgs_contributed, contributors, repos_via_orgs |
| orgs | string[] | Lower-cased org handles (public memberships + orgs shipped in). Pre-2026-12-10 rows had \`org_hashes\` (ignored) |
| top.{tasks,libraries,languages,sdks,licenses,liked_authors} | {name,count}[] | ≤ 5 each |
| top_repo | {repo_id,kind,likes,downloads_30d}? | Best public repo created in 2026 |
| taste.{version,core,distinct} | string? | Hub Twin signature |
| taste.dims | {k,w}[] | Sparse L2-normalised vector (taste@2; taste@1 rows also had \`auth:<hash>\` buckets, ignored on read) |
| voice.{key,model,lines,mentions} | struct? | The four lines the model wrote, reused when the Wrapped is opened again. Null when the built-in copy was used |
| twin.{handle,algo,matched_at} | string? | The Hub Twin this person was given. It stays the same |

## History line (\`history_version: 1\`)

\`run_id, generated_at, recorded_at, versions{…}, persona{huggy_id,tier,archetype_title},
headline{created{models,datasets,spaces,total}, maintained_total, likes_given, likes_received,
downloads_30d, papers, active_months, peak_hour, chronotype, badges}, taste{core,distinct}\`

Readers must ignore unknown fields and accept v1 rows.

## Removal

Removing a subject deletes the card, the metadata row, the record JSON, the
index line and the history file in a single commit. Earlier commits still hold
them until the git history is squashed: \`scripts/setup-dataset.ts --squash --confirm\`
(also frees the storage of replaced card images). Not reversible.
`;
