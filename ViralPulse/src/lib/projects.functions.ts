import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  startTikTokScrape,
  getApifyRunStatus,
  fetchApifyDatasetItems,
  filterByDays,
  type TikTokItem,
} from "./apify.server";

const CreateProjectSchema = z.object({
  name: z.string().min(1).max(120),
  niche: z.string().max(120).optional().default(""),
  keywords: z.array(z.string().min(1).max(80)).max(20).default([]),
  hashtags: z.array(z.string().min(1).max(80)).max(20).default([]),
});

export const listProjects = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase } = context;
    const { data, error } = await supabase
      .from("projects")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return { projects: data ?? [] };
  });

export const createProject = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => CreateProjectSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { data: row, error } = await supabase
      .from("projects")
      .insert({
        user_id: userId,
        name: data.name,
        niche: data.niche || null,
        keywords: data.keywords,
        hashtags: data.hashtags,
      })
      .select()
      .single();
    if (error) throw new Error(error.message);
    return { project: row };
  });

export const deleteProject = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const { error } = await supabase.from("projects").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const getProject = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const [{ data: project, error: pErr }, { data: videos, error: vErr }, { data: runs, error: rErr }] =
      await Promise.all([
        supabase.from("projects").select("*").eq("id", data.id).single(),
        supabase
          .from("videos")
          .select("*")
          .eq("project_id", data.id)
          .order("scraped_at", { ascending: false })
          .order("plays", { ascending: false })
          .limit(500),
        supabase
          .from("scrape_runs")
          .select("*")
          .eq("project_id", data.id)
          .order("started_at", { ascending: false })
          .limit(10),
      ]);
    if (pErr) throw new Error(pErr.message);
    if (vErr) throw new Error(vErr.message);
    if (rErr) throw new Error(rErr.message);
    return { project, videos: videos ?? [], runs: runs ?? [] };
  });

/**
 * Start a TikTok scrape as a background job. Returns immediately with the
 * scrape_runs row id; the UI polls `pollScrapeRun` for completion.
 */
export const runScrape = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        projectId: z.string().uuid(),
        resultsPerPage: z.number().int().min(1).max(1000).default(30),
        days: z.union([z.literal(1), z.literal(7), z.literal(30)]).optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;

    const { data: project, error: pErr } = await supabase
      .from("projects")
      .select("*")
      .eq("id", data.projectId)
      .single();
    if (pErr || !project) throw new Error(pErr?.message ?? "Project not found");

    const { runId } = await startTikTokScrape({
      keywords: project.keywords ?? [],
      hashtags: project.hashtags ?? [],
      resultsPerPage: data.resultsPerPage,
      days: data.days,
    });

    const { data: runRow, error: runErr } = await supabase
      .from("scrape_runs")
      .insert({
        project_id: project.id,
        user_id: userId,
        status: "running",
        apify_run_id: runId,
      })
      .select()
      .single();
    if (runErr || !runRow) throw new Error(runErr?.message ?? "Failed to record run");

    // Stash the chosen `days` window on the run row via raw_data? scrape_runs has
    // no such column — keep `days` client-side; poll fn re-applies via project +
    // a passed `days` arg if needed. For now poll doesn't filter (Apify already
    // honoured oldestPostDate at start time).

    return { runId: runRow.id, apifyRunId: runId, status: "running" as const };
  });

/**
 * Poll a background scrape run. If Apify has finished, ingest its dataset
 * into `videos` and mark the run completed.
 */
export const pollScrapeRun = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        runRowId: z.string().uuid(),
        days: z.union([z.literal(1), z.literal(7), z.literal(30)]).optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;

    const { data: runRow, error: rErr } = await supabase
      .from("scrape_runs")
      .select("*")
      .eq("id", data.runRowId)
      .single();
    if (rErr || !runRow) throw new Error(rErr?.message ?? "Run not found");

    // Terminal states — short-circuit
    if (runRow.status === "completed" || runRow.status === "failed") {
      return {
        status: runRow.status as "completed" | "failed",
        videoCount: runRow.video_count ?? 0,
        error: runRow.error ?? null,
      };
    }

    if (!runRow.apify_run_id) {
      return { status: "running" as const, videoCount: 0, error: null };
    }

    let statusRes: Awaited<ReturnType<typeof getApifyRunStatus>>;
    try {
      statusRes = await getApifyRunStatus(runRow.apify_run_id);
    } catch (e) {
      // Transient — keep status as running, surface no error yet.
      const msg = e instanceof Error ? e.message : String(e);
      return { status: "running" as const, videoCount: 0, error: null, note: msg };
    }

    const apifyStatus = statusRes.status;
    if (apifyStatus === "FAILED" || apifyStatus === "ABORTED" || apifyStatus === "TIMED-OUT") {
      await supabase
        .from("scrape_runs")
        .update({
          status: "failed",
          error: `Apify run ${apifyStatus.toLowerCase()}`,
          completed_at: new Date().toISOString(),
        })
        .eq("id", runRow.id);
      return { status: "failed" as const, videoCount: 0, error: `Apify run ${apifyStatus.toLowerCase()}` };
    }

    if (apifyStatus !== "SUCCEEDED") {
      return { status: "running" as const, videoCount: 0, error: null };
    }

    // SUCCEEDED — fetch dataset and ingest
    try {
      const datasetId = statusRes.datasetId;
      if (!datasetId) throw new Error("Apify run missing dataset id");
      const rawItems = await fetchApifyDatasetItems<TikTokItem>(datasetId);
      const items = filterByDays(rawItems, data.days);

      const rows = items.map((it) => ({
        project_id: runRow.project_id,
        user_id: userId,
        scrape_run_id: runRow.id,
        tiktok_id: it.id ?? null,
        tiktok_url: it.webVideoUrl ?? null,
        author_username: it.authorMeta?.name ?? null,
        author_name: it.authorMeta?.nickName ?? null,
        caption: it.text ?? null,
        hashtags: (it.hashtags ?? []).map((h) => h?.name ?? "").filter(Boolean),
        likes: it.diggCount ?? 0,
        comments_count: it.commentCount ?? 0,
        shares: it.shareCount ?? 0,
        plays: it.playCount ?? 0,
        duration_seconds: it.videoMeta?.duration ?? null,
        posted_at: it.createTimeISO ?? null,
        thumbnail_url: it.videoMeta?.coverUrl ?? null,
        raw_data: JSON.parse(JSON.stringify(it)),
      }));

      if (rows.length > 0) {
        const { error: insErr } = await supabaseAdmin
          .from("videos")
          .upsert(rows, { onConflict: "project_id,tiktok_id", ignoreDuplicates: false });
        if (insErr) throw new Error(insErr.message);
      }

      await supabase
        .from("scrape_runs")
        .update({
          status: "completed",
          video_count: rows.length,
          completed_at: new Date().toISOString(),
        })
        .eq("id", runRow.id);

      return { status: "completed" as const, videoCount: rows.length, error: null };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      await supabase
        .from("scrape_runs")
        .update({
          status: "failed",
          error: msg.slice(0, 1000),
          completed_at: new Date().toISOString(),
        })
        .eq("id", runRow.id);
      return { status: "failed" as const, videoCount: 0, error: msg };
    }
  });
