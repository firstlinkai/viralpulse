<div align="center">

<img width="1472" height="432" alt="image" src="https://github.com/user-attachments/assets/b815b889-990c-49eb-8918-1a3114a22e8f" />



# ⚡ ViralPulse

**AI-powered TikTok competitive research for content creators and marketers.**

Track viral TikTok content in your niche, analyse hooks and engagement patterns, and understand your audience — without spending hours scrolling the app.

[![Built with Lovable](https://img.shields.io/badge/Built%20with-Lovable-7C3AED?style=flat-square)](https://lovable.dev)
[![TanStack Start](https://img.shields.io/badge/TanStack%20Start-1.x-EF4444?style=flat-square)](https://tanstack.com/start)
[![Supabase](https://img.shields.io/badge/Supabase-BaaS-3ECF8E?style=flat-square)](https://supabase.com)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?style=flat-square)](https://www.typescriptlang.org)

</div>

---

## 📖 What is ViralPulse?

ViralPulse is a SaaS research platform that automates TikTok competitive research. You tell it a keyword, hashtag, or niche — it scrapes the top-performing videos, ranks them by engagement, and lets you run AI analysis on any video with a single click.

**The core loop:**

1. **Create a project** — define the keywords and hashtags for your niche.
2. **Run a scrape** — ViralPulse pulls the latest TikToks via the Apify TikTok actor.
3. **Browse ranked videos** — videos are sorted by plays, likes, shares, and comments.
4. **Run AI analysis** — get a structured breakdown of what makes a video work (hook, themes, replication tips) and what the comment section reveals about your audience.

---

## ✨ Features

- **Keyword & hashtag tracking** — build research projects around the topics that matter to your niche.
- **On-demand TikTok scraping** — powered by the [Apify TikTok Scraper](https://apify.com/clockworks/tiktok-scraper). Returns up to 1,000 videos per run with plays, likes, shares, comments, author info, and more.
- **Date-range filtering** — scrape videos from the last 1, 7, or 30 days.
- **Ranked video dashboard** — sort by any engagement metric to spot top performers instantly.
- **AI video analysis** — uses Google Gemini 2.5 Flash (via the Lovable AI Gateway) to identify hooks, content types, themes, target audience, and replication tips.
- **AI comment analysis** — scrapes up to 120 comments per video and runs sentiment analysis to surface praise, criticism, common questions, and engagement signals.
- **Background job polling** — scrapes and comment analysis run as async jobs; the UI polls until completion without blocking the user.
- **Multi-tenant auth** — Supabase Auth + Row Level Security ensures each user's data is fully isolated.
- **Duplicate-safe ingestion** — `UNIQUE` constraint on `(project_id, tiktok_id)` prevents duplicate videos across re-scrapes.

---

## 🗂 Project Structure

```
viralPulse/
├── src/
│   ├── routes/                        # File-based routing (TanStack Start)
│   │   ├── __root.tsx                 # App shell / global layout
│   │   ├── index.tsx                  # Landing page
│   │   ├── login.tsx                  # Sign-in / sign-up
│   │   ├── _authenticated.tsx         # Auth-guarded layout
│   │   └── _authenticated/
│   │       ├── dashboard.tsx          # Projects dashboard
│   │       └── projects.$projectId.tsx # Project detail + video list
│   ├── lib/
│   │   ├── apify.server.ts            # Apify TikTok scraper client
│   │   ├── apify-comments.server.ts   # Apify comments scraper client
│   │   ├── ai-gateway.server.ts       # Lovable AI Gateway (Gemini)
│   │   ├── analysis.functions.ts      # Server functions: video & comment AI analysis
│   │   ├── projects.functions.ts      # Server functions: CRUD + scrape orchestration
│   │   ├── config.server.ts           # Server-only env config helper
│   │   ├── error-capture.ts           # SSR error capture utility
│   │   └── utils.ts                   # Shared utilities (cn, etc.)
│   ├── integrations/supabase/
│   │   ├── client.ts                  # Browser Supabase client
│   │   ├── client.server.ts           # Server Supabase admin client
│   │   ├── auth-middleware.ts         # requireSupabaseAuth middleware
│   │   ├── auth-attacher.ts           # Attaches auth headers to server requests
│   │   └── types.ts                   # Auto-generated Supabase DB types
│   ├── hooks/
│   │   ├── use-auth.tsx               # Auth state hook
│   │   └── use-mobile.tsx             # Mobile breakpoint hook
│   ├── components/ui/                 # shadcn/ui component library
│   ├── styles.css                     # Global Tailwind CSS
│   ├── router.tsx                     # TanStack Router config
│   ├── server.ts                      # SSR server entry with error handling
│   └── start.ts                       # App entry point
├── supabase/
│   ├── config.toml                    # Supabase project config
│   └── migrations/                    # Database migration SQL files
├── vite.config.ts                     # Vite + Lovable config
├── tsconfig.json
├── package.json
└── .env                               # Environment variables (see setup)
```

---

## 🛠 Tech Stack

| Layer | Technology | Purpose |
|---|---|---|
| **Frontend** | [Lovable](https://lovable.dev) (React 19 + Vite 7) | UI framework and build tooling |
| **Routing / SSR** | [TanStack Start](https://tanstack.com/start) + [TanStack Router](https://tanstack.com/router) | File-based routing with SSR and server functions |
| **Backend / Auth** | [Supabase](https://supabase.com) | Postgres, Auth, Row Level Security |
| **Scraping** | [Apify](https://apify.com) — `clockworks/tiktok-scraper` | TikTok data collection and comment scraping |
| **AI** | [Google Gemini 2.5 Flash](https://deepmind.google/technologies/gemini/) via [Lovable AI Gateway](https://docs.lovable.dev) | Video and comment analysis |
| **UI Components** | [shadcn/ui](https://ui.shadcn.com) + [Radix UI](https://www.radix-ui.com) | Accessible component primitives |
| **Styling** | [Tailwind CSS v4](https://tailwindcss.com) | Utility-first styling |
| **State / Data** | [TanStack Query](https://tanstack.com/query) | Server state management and polling |
| **Forms** | [React Hook Form](https://react-hook-form.com) + [Zod](https://zod.dev) | Form handling and validation |
| **Package Manager** | [Bun](https://bun.sh) | Fast installs and script runner |
| **Deployment** | Cloudflare Workers (via Nitro) | Edge SSR deployment target |

---

## 🗄 Database Schema

All tables have **Row Level Security (RLS)** enabled. Users can only access their own data.

### `profiles`
Auto-created on signup via a Postgres trigger on `auth.users`.

| Column | Type | Description |
|---|---|---|
| `id` | UUID (PK) | Mirrors `auth.users.id` |
| `email` | Text | User's email address |
| `display_name` | Text | Derived from email prefix on creation |
| `created_at` | Timestamptz | Account creation time |
| `updated_at` | Timestamptz | Last profile update |

### `projects`
A research project groups related scrapes around a set of keywords/hashtags.

| Column | Type | Description |
|---|---|---|
| `id` | UUID (PK) | Project identifier |
| `user_id` | UUID (FK) | Owner (RLS scoped) |
| `name` | Text | User-defined project name |
| `niche` | Text | Optional niche descriptor |
| `keywords` | Text[] | Keywords to scrape |
| `hashtags` | Text[] | Hashtags to scrape |
| `status` | Text | `active` or `archived` |

### `scrape_runs`
One row per scrape job. Tracks Apify run status and video count.

| Column | Type | Description |
|---|---|---|
| `id` | UUID (PK) | Run identifier |
| `project_id` | UUID (FK) | Parent project |
| `apify_run_id` | Text | Apify actor run ID for polling |
| `status` | Text | `pending` → `running` → `completed` / `failed` |
| `video_count` | Integer | Videos ingested in this run |
| `error` | Text | Error message if failed |

### `videos`
Central store for scraped TikTok video data and AI analysis results.

| Column | Type | Description |
|---|---|---|
| `id` | UUID (PK) | Video record identifier |
| `project_id` | UUID (FK) | Parent project |
| `tiktok_id` | Text | Native TikTok video ID (unique per project) |
| `tiktok_url` | Text | Direct video URL |
| `author_username` | Text | Creator handle |
| `caption` | Text | Video caption |
| `hashtags` | Text[] | Hashtags from the caption |
| `likes` | Integer | Like count |
| `comments_count` | Integer | Comment count |
| `shares` | Integer | Share count |
| `plays` | Bigint | Play count |
| `duration_seconds` | Integer | Video duration |
| `posted_at` | Timestamptz | Original TikTok publish date |
| `thumbnail_url` | Text | Cover image URL |
| `raw_data` | JSONB | Full Apify response object |
| `video_analysis` | JSONB | AI video analysis result |
| `comments_analysis` | JSONB | AI comment analysis result |
| `comments_analysis_status` | Text | `running` / `completed` / `failed` |
| `comments_apify_run_id` | Text | Apify comments run ID for polling |

---

## ⚙️ AI Analysis

Both analysis types are triggered on-demand from the video detail view. They run as background jobs — the UI polls for completion.

### Video Analysis (`analyzeVideo`)
Sends video metadata (caption, author, hashtags, engagement counts, duration) to **Gemini 2.5 Flash** and returns:

```json
{
  "hook": "...",
  "content_type": "...",
  "themes": ["..."],
  "why_it_works": ["..."],
  "target_audience": "...",
  "replication_tips": ["..."],
  "estimated_viral_factor": "low | medium | high"
}
```

### Comment Analysis (`startCommentsAnalysis` → `pollCommentsAnalysis`)
Scrapes up to 100 comments via the Apify comments actor, then sends up to 120 comment texts to **Gemini 2.5 Flash** and returns:

```json
{
  "sentiment": { "positive": 0, "neutral": 0, "negative": 0 },
  "overall_mood": "...",
  "top_themes": ["..."],
  "key_praise": ["..."],
  "key_criticism": ["..."],
  "common_questions": ["..."],
  "engagement_signals": "...",
  "sample_count": 0
}
```

> **Minimum threshold:** Videos with fewer than 20 comments are flagged as `insufficient_data` — no AI call is made and no credits are consumed.

---

## 🚀 Getting Started

### Prerequisites

- [Bun](https://bun.sh) v1.x
- A [Supabase](https://supabase.com) project
- An [Apify](https://apify.com) account with access to `clockworks/tiktok-scraper`
- A [Lovable](https://lovable.dev) account (for the AI Gateway key)

### 1. Clone the repository

```bash
git clone https://github.com/your-username/viralpulse.git
cd viralpulse
```

### 2. Install dependencies

```bash
bun install
```

### 3. Configure environment variables

Copy the example env file and fill in your values:

```bash
cp .env.example .env
```

```env
# Supabase — public (safe for browser)
VITE_SUPABASE_URL=https://your-project-id.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=your_supabase_anon_key

# Supabase — server-only
SUPABASE_URL=https://your-project-id.supabase.co
SUPABASE_PUBLISHABLE_KEY=your_supabase_anon_key
SUPABASE_SERVICE_ROLE_KEY=your_supabase_service_role_key

# Apify
APIFY_API_TOKEN=your_apify_api_token

# Lovable AI Gateway
LOVABLE_API_KEY=your_lovable_api_key
```

> ⚠️ **Never commit your `.env` file.** It is already listed in `.gitignore`. The `SUPABASE_SERVICE_ROLE_KEY` and `APIFY_API_TOKEN` must stay server-side only — they are accessed exclusively in `.server.ts` files.

### 4. Apply database migrations

Using the [Supabase CLI](https://supabase.com/docs/guides/cli):

```bash
supabase link --project-ref your-project-id
supabase db push
```

Or paste the contents of `supabase/migrations/` directly into the Supabase SQL Editor.

### 5. Run the development server

```bash
bun run dev
```

Open [http://localhost:3000](http://localhost:3000).

---

## 📜 Available Scripts

| Script | Description |
|---|---|
| `bun run dev` | Start the Vite development server with HMR |
| `bun run build` | Production build (targets Cloudflare Workers via Nitro) |
| `bun run build:dev` | Development build |
| `bun run preview` | Preview the production build locally |
| `bun run lint` | Run ESLint |
| `bun run format` | Run Prettier across the project |

---

## 🔒 Security

- **Row Level Security** is enabled on all tables. Every query is automatically scoped to `auth.uid()` — users cannot read or modify each other's data.
- **Server-only secrets** — Apify, Lovable AI Gateway, and Supabase service role keys are read exclusively in `.server.ts` files. Vite's module bundler prevents these from ever reaching the browser bundle.
- **Input validation** — all server functions validate their inputs with Zod schemas before any database or API call.
- **Duplicate prevention** — a unique index on `(project_id, tiktok_id)` prevents duplicate video records across re-scrapes using `upsert`.

---

## 🌐 Deployment

The project is configured to deploy to **Cloudflare Workers** via [Nitro](https://nitro.unjs.io). The `vite.config.ts` uses `@lovable.dev/vite-tanstack-config` which handles the Nitro/Cloudflare target automatically.

For production, set all environment variables in your Cloudflare Workers dashboard (or via `wrangler.toml` secrets) — **not** in a committed `.env` file.

```bash
bun run build
# then deploy with Wrangler or via the Lovable platform
```

---

## 🤝 Contributing

1. Fork the repository.
2. Create a feature branch: `git checkout -b feat/your-feature`
3. Commit your changes: `git commit -m 'feat: add your feature'`
4. Push to the branch: `git push origin feat/your-feature`
5. Open a Pull Request.

Please run `bun run lint` and `bun run format` before submitting.

---
## Screenshots

<img width="1160" height="661" alt="image" src="https://github.com/user-attachments/assets/e87111c5-7a3d-4bd6-ab48-e67694de479d" />

<img width="1150" height="858" alt="image" src="https://github.com/user-attachments/assets/110263f8-3555-46e6-abf6-b5ae06a51ff7" />

<img width="1127" height="860" alt="image" src="https://github.com/user-attachments/assets/aef00acf-eb3a-4595-9e93-32c23dfa1fec" />


---

## 📄 License

This project is private and proprietary. All rights reserved.

---

<div align="center">
Built with ⚡ by the ViralPulse team
</div>
