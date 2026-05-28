// Apify TikTok comments scraper (server-only) — start-only helper.
// Status polling and dataset fetching are shared with apify.server.ts.

export type TikTokComment = {
  text?: string;
  diggCount?: number;
  uniqueId?: string;
  replyCommentTotal?: number;
  [k: string]: unknown;
};

const ACTOR_ID = "clockworks~tiktok-comments-scraper";

export async function startTikTokCommentsScrape(
  postUrls: string[],
  maxCommentsPerPost = 100,
): Promise<{ runId: string; datasetId?: string }> {
  const token = process.env.APIFY_API_TOKEN;
  if (!token) throw new Error("APIFY_API_TOKEN is not configured");
  if (postUrls.length === 0) throw new Error("No post URLs provided");

  const res = await fetch(
    `https://api.apify.com/v2/acts/${ACTOR_ID}/runs?token=${encodeURIComponent(token)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        postURLs: postUrls,
        commentsPerPost: maxCommentsPerPost,
        maxRepliesPerComment: 0,
      }),
    },
  );
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Apify comments start failed (${res.status}): ${text.slice(0, 400)}`);
  }
  const json = (await res.json()) as {
    data?: { id?: string; defaultDatasetId?: string };
  };
  const runId = json.data?.id;
  if (!runId) throw new Error("Apify did not return a run id");
  return { runId, datasetId: json.data?.defaultDatasetId };
}
