// Apify TikTok scraper helper (server-only)
// Background-job pattern: kick off an Apify run, poll status, fetch dataset.

type ScrapeInput = {
  keywords: string[];
  hashtags: string[];
  resultsPerPage?: number;
  /** Only return videos posted within the last N days (1, 7, or 30). */
  days?: 1 | 7 | 30;
};

export type TikTokItem = {
  id?: string;
  webVideoUrl?: string;
  text?: string;
  createTimeISO?: string;
  authorMeta?: { name?: string; nickName?: string };
  hashtags?: Array<{ name?: string }>;
  diggCount?: number;
  shareCount?: number;
  playCount?: number;
  commentCount?: number;
  videoMeta?: { duration?: number; coverUrl?: string };
  [k: string]: unknown;
};

const SCRAPER_ACTOR = "clockworks~tiktok-scraper";

function getToken(): string {
  const token = process.env.APIFY_API_TOKEN;
  if (!token) throw new Error("APIFY_API_TOKEN is not configured");
  return token;
}

/** Kick off a TikTok scrape run and return the Apify run id immediately. */
export async function startTikTokScrape(
  input: ScrapeInput,
): Promise<{ runId: string; datasetId?: string }> {
  const token = getToken();

  const searchQueries = [
    ...input.keywords,
    ...input.hashtags.map((h) => (h.startsWith("#") ? h : `#${h}`)),
  ].filter(Boolean);

  if (searchQueries.length === 0) {
    throw new Error("Provide at least one keyword or hashtag");
  }

  const requested = Math.max(1, Math.min(input.resultsPerPage ?? 30, 1000));
  const days = input.days;

  let oldestPostDate: string | undefined;
  if (days) {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() - days);
    oldestPostDate = d.toISOString().slice(0, 10);
  }

  const body: Record<string, unknown> = {
    searchQueries,
    resultsPerPage: requested,
    shouldDownloadVideos: false,
    shouldDownloadCovers: false,
    shouldDownloadSubtitles: false,
    proxyConfiguration: { useApifyProxy: true },
  };
  if (oldestPostDate) {
    body.oldestPostDate = oldestPostDate;
    body.oldestPostDateUnified = oldestPostDate;
  }

  const res = await fetch(
    `https://api.apify.com/v2/acts/${SCRAPER_ACTOR}/runs?token=${encodeURIComponent(token)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
  );
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Apify start failed (${res.status}): ${text.slice(0, 400)}`);
  }
  const json = (await res.json()) as {
    data?: { id?: string; defaultDatasetId?: string };
  };
  const runId = json.data?.id;
  if (!runId) throw new Error("Apify did not return a run id");
  return { runId, datasetId: json.data?.defaultDatasetId };
}

export type ApifyRunStatus =
  | "READY"
  | "RUNNING"
  | "SUCCEEDED"
  | "FAILED"
  | "ABORTED"
  | "TIMED-OUT"
  | string;

export async function getApifyRunStatus(
  runId: string,
): Promise<{ status: ApifyRunStatus; datasetId?: string }> {
  const token = getToken();
  const res = await fetch(
    `https://api.apify.com/v2/actor-runs/${runId}?token=${encodeURIComponent(token)}`,
  );
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Apify status fetch failed (${res.status}): ${text.slice(0, 400)}`);
  }
  const json = (await res.json()) as {
    data?: { status?: string; defaultDatasetId?: string };
  };
  return {
    status: (json.data?.status ?? "RUNNING") as ApifyRunStatus,
    datasetId: json.data?.defaultDatasetId,
  };
}

export async function fetchApifyDatasetItems<T = unknown>(datasetId: string): Promise<T[]> {
  const token = getToken();
  const res = await fetch(
    `https://api.apify.com/v2/datasets/${datasetId}/items?clean=true&format=json&token=${encodeURIComponent(token)}`,
  );
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Apify dataset fetch failed (${res.status}): ${text.slice(0, 400)}`);
  }
  const items = (await res.json()) as T[];
  return Array.isArray(items) ? items : [];
}

/** Filter TikTok items to the last N days (defensive client-side cutoff). */
export function filterByDays(items: TikTokItem[], days?: 1 | 7 | 30): TikTokItem[] {
  if (!days) return items;
  const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
  return items.filter((it) => {
    if (!it.createTimeISO) return false;
    const t = new Date(it.createTimeISO).getTime();
    return Number.isFinite(t) && t >= cutoff;
  });
}
