import { createServerFn } from "@tanstack/react-start";
import { generateText } from "ai";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getLovableModel } from "./ai-gateway.server";
import { startTikTokCommentsScrape, type TikTokComment } from "./apify-comments.server";
import { getApifyRunStatus, fetchApifyDatasetItems } from "./apify.server";

const IdInput = z.object({ videoId: z.string().uuid() });

function safeJson(text: string): Record<string, unknown> {
  const trimmed = text.trim().replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim();
  try {
    const v = JSON.parse(trimmed);
    return typeof v === "object" && v !== null ? (v as Record<string, unknown>) : { value: v };
  } catch {
    return { raw: text };
  }
}

export const analyzeVideo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => IdInput.parse(input))
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const { data: video, error } = await supabase
      .from("videos")
      .select("*")
      .eq("id", data.videoId)
      .single();
    if (error || !video) throw new Error(error?.message ?? "Video not found");

    const prompt = `You are a TikTok virality analyst. Analyze this video and return STRICT JSON with keys:
{
  "hook": string,
  "content_type": string,
  "themes": string[],
  "why_it_works": string[],
  "target_audience": string,
  "replication_tips": string[],
  "estimated_viral_factor": "low" | "medium" | "high"
}

Video data:
Caption: ${video.caption ?? "(none)"}
Author: @${video.author_username ?? "unknown"} (${video.author_name ?? ""})
Hashtags: ${(video.hashtags ?? []).join(", ")}
Plays: ${video.plays}, Likes: ${video.likes}, Comments: ${video.comments_count}, Shares: ${video.shares}
Duration: ${video.duration_seconds ?? "?"}s

Return ONLY the JSON object.`;

    const result = await generateText({ model: getLovableModel("google/gemini-2.5-flash"), prompt });
    const analysis = safeJson(result.text);

    await supabase
      .from("videos")
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .update({ video_analysis: analysis as any, analysis_updated_at: new Date().toISOString() })
      .eq("id", video.id);

    return { analysisJson: JSON.stringify(analysis) };
  });

/**
 * Start a background comments-analysis job. Validates that the video has
 * enough comments, kicks off an Apify comments run, and stores the run id.
 * The UI polls `pollCommentsAnalysis` for completion.
 */
export const startCommentsAnalysis = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => IdInput.parse(input))
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const { data: video, error } = await supabase
      .from("videos")
      .select("*")
      .eq("id", data.videoId)
      .single();
    if (error || !video) throw new Error(error?.message ?? "Video not found");
    if (!video.tiktok_url) throw new Error("Video has no TikTok URL");

    const reported = video.comments_count ?? 0;
    if (reported < 20) {
      const payload = {
        insufficient_data: true,
        message: `This video only has ${reported} comments. At least 20 are required to run a meaningful analysis.`,
        comments_count: reported,
      };
      await supabase
        .from("videos")
        .update({
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          comments_analysis: payload as any,
          comments_analysis_status: "completed",
          comments_analysis_error: null,
          analysis_updated_at: new Date().toISOString(),
        })
        .eq("id", video.id);
      return { status: "completed" as const, insufficient: true };
    }

    const { runId } = await startTikTokCommentsScrape([video.tiktok_url], 100);
    await supabase
      .from("videos")
      .update({
        comments_apify_run_id: runId,
        comments_analysis_status: "running",
        comments_analysis_error: null,
      })
      .eq("id", video.id);

    return { status: "running" as const, runId };
  });

export const pollCommentsAnalysis = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => IdInput.parse(input))
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const { data: video, error } = await supabase
      .from("videos")
      .select("*")
      .eq("id", data.videoId)
      .single();
    if (error || !video) throw new Error(error?.message ?? "Video not found");

    const currentStatus = video.comments_analysis_status as string | null;
    if (currentStatus === "completed" || currentStatus === "failed") {
      return {
        status: currentStatus as "completed" | "failed",
        analysisJson: video.comments_analysis ? JSON.stringify(video.comments_analysis) : null,
        error: video.comments_analysis_error ?? null,
      };
    }
    if (!video.comments_apify_run_id) {
      return { status: "running" as const, analysisJson: null, error: null };
    }

    let statusRes: Awaited<ReturnType<typeof getApifyRunStatus>>;
    try {
      statusRes = await getApifyRunStatus(video.comments_apify_run_id);
    } catch {
      return { status: "running" as const, analysisJson: null, error: null };
    }

    const apifyStatus = statusRes.status;
    if (apifyStatus === "FAILED" || apifyStatus === "ABORTED" || apifyStatus === "TIMED-OUT") {
      const msg = `Apify run ${apifyStatus.toLowerCase()}`;
      await supabase
        .from("videos")
        .update({ comments_analysis_status: "failed", comments_analysis_error: msg })
        .eq("id", video.id);
      return { status: "failed" as const, analysisJson: null, error: msg };
    }
    if (apifyStatus !== "SUCCEEDED") {
      return { status: "running" as const, analysisJson: null, error: null };
    }

    // SUCCEEDED — fetch comments and run AI
    try {
      const datasetId = statusRes.datasetId;
      if (!datasetId) throw new Error("Apify run missing dataset id");
      const comments = await fetchApifyDatasetItems<TikTokComment>(datasetId);
      const commentTexts = comments
        .map((c) => c.text)
        .filter((t): t is string => Boolean(t && t.trim()))
        .slice(0, 120);

      if (commentTexts.length < 20) {
        const payload = {
          insufficient_data: true,
          message: `Only ${commentTexts.length} comments could be scraped. At least 20 are required to run a meaningful analysis.`,
          comments_count: commentTexts.length,
        };
        await supabase
          .from("videos")
          .update({
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            comments_analysis: payload as any,
            comments_analysis_status: "completed",
            analysis_updated_at: new Date().toISOString(),
          })
          .eq("id", video.id);
        return { status: "completed" as const, analysisJson: JSON.stringify(payload), error: null };
      }

      const prompt = `Analyze these TikTok comments and return STRICT JSON:
{
  "sentiment": { "positive": number, "neutral": number, "negative": number },
  "overall_mood": string,
  "top_themes": string[],
  "key_praise": string[],
  "key_criticism": string[],
  "common_questions": string[],
  "engagement_signals": string,
  "sample_count": number
}

Rules:
- "common_questions" MUST contain the 3 to 5 most frequently asked / most representative audience questions, ranked by frequency. Never return more than 5.
- "top_themes", "key_praise", "key_criticism" MUST each have at most 5 items.

Comments (${commentTexts.length}):
${commentTexts.map((c, i) => `${i + 1}. ${c.slice(0, 280)}`).join("\n")}

Return ONLY the JSON object.`;
      const result = await generateText({ model: getLovableModel("google/gemini-2.5-flash"), prompt });
      const analysis = safeJson(result.text);
      if (Array.isArray((analysis as Record<string, unknown>).common_questions)) {
        (analysis as Record<string, unknown>).common_questions = (
          (analysis as { common_questions: unknown[] }).common_questions
        ).slice(0, 5);
      }

      await supabase
        .from("videos")
        .update({
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          comments_analysis: analysis as any,
          comments_analysis_status: "completed",
          comments_analysis_error: null,
          analysis_updated_at: new Date().toISOString(),
        })
        .eq("id", video.id);

      return { status: "completed" as const, analysisJson: JSON.stringify(analysis), error: null };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      await supabase
        .from("videos")
        .update({ comments_analysis_status: "failed", comments_analysis_error: msg.slice(0, 1000) })
        .eq("id", video.id);
      return { status: "failed" as const, analysisJson: null, error: msg };
    }
  });
