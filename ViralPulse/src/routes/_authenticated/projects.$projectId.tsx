import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import type * as React from "react";
import { useState } from "react";
import { getProject, runScrape, pollScrapeRun } from "@/lib/projects.functions";
import { analyzeVideo, startCommentsAnalysis, pollCommentsAnalysis } from "@/lib/analysis.functions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import {
  ArrowLeft,
  RefreshCw,
  ExternalLink,
  Heart,
  MessageCircle,
  Play,
  Share2,
  Sparkles,
  MessagesSquare,
  Flame,
} from "lucide-react";

export const Route = createFileRoute("/_authenticated/projects/$projectId")({
  head: () => ({ meta: [{ title: "Project — ViralPulse" }] }),
  component: ProjectPage,
});

function fmt(n: number | null | undefined) {
  if (n == null) return "—";
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + "M";
  if (n >= 1_000) return (n / 1_000).toFixed(1) + "K";
  return String(n);
}

function fmtDate(s: string | null | undefined) {
  if (!s) return "—";
  const d = new Date(s);
  if (isNaN(d.getTime())) return "—";
  return d.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function titleCase(k: string) {
  return k
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function AnalysisView({ data }: { data: unknown }) {
  if (data == null) return null;
  if (
    typeof data === "object" &&
    data !== null &&
    (data as Record<string, unknown>).insufficient_data
  ) {
    const d = data as { message?: string };
    return (
      <div className="rounded border border-amber-500/30 bg-amber-500/10 p-4 text-sm">
        <p className="font-medium">Not enough data</p>
        <p className="mt-1 text-muted-foreground">
          {d.message ?? "Insufficient comment data for analysis."}
        </p>
      </div>
    );
  }
  return <div className="space-y-3 text-sm">{renderNode(data)}</div>;
}

function renderNode(node: unknown, depth = 0): React.ReactNode {
  if (node == null) return <span className="text-muted-foreground">—</span>;
  if (typeof node === "string" || typeof node === "number" || typeof node === "boolean") {
    return String(node);
  }
  if (Array.isArray(node)) {
    if (node.length === 0) return <span className="text-muted-foreground">—</span>;
    const primitive = node.every(
      (v) => typeof v === "string" || typeof v === "number" || typeof v === "boolean",
    );
    if (primitive) {
      return (
        <ul className="ml-5 list-disc space-y-1">
          {node.map((v, i) => (
            <li key={i}>{String(v)}</li>
          ))}
        </ul>
      );
    }
    return (
      <ul className="ml-5 list-disc space-y-2">
        {node.map((v, i) => (
          <li key={i}>{renderNode(v, depth + 1)}</li>
        ))}
      </ul>
    );
  }
  if (typeof node === "object") {
    const entries = Object.entries(node as Record<string, unknown>);
    return (
      <div className={depth === 0 ? "space-y-4" : "space-y-2"}>
        {entries.map(([k, v]) => {
          const HeadingTag = depth === 0 ? "h3" : "h4";
          const headingClass =
            depth === 0
              ? "text-sm font-semibold uppercase tracking-wide text-muted-foreground"
              : "text-sm font-medium";
          return (
            <div key={k} className="space-y-1">
              <HeadingTag className={headingClass}>{titleCase(k)}</HeadingTag>
              <div>{renderNode(v, depth + 1)}</div>
            </div>
          );
        })}
      </div>
    );
  }
  return null;
}


// Virality score per PRD: weighted engagement rate.
// VS = ((likes + 2*comments + 3*shares) / max(plays,1)) * 1000, capped at 100.
function viralityScore(v: {
  likes?: number | null;
  comments_count?: number | null;
  shares?: number | null;
  plays?: number | null;
}): number {
  const likes = v.likes ?? 0;
  const comments = v.comments_count ?? 0;
  const shares = v.shares ?? 0;
  const plays = Math.max(v.plays ?? 0, 1);
  const raw = ((likes + 2 * comments + 3 * shares) / plays) * 1000;
  return Math.min(100, Math.round(raw * 10) / 10);
}

function vsTone(score: number) {
  if (score >= 60) return "bg-primary text-primary-foreground";
  if (score >= 30) return "bg-secondary text-secondary-foreground";
  return "bg-muted text-muted-foreground";
}

type AnalysisModal =
  | { kind: "video" | "comments"; title: string; loading: boolean; data: unknown | null }
  | null;

function ProjectPage() {
  const { projectId } = Route.useParams();
  const get = useServerFn(getProject);
  const scrape = useServerFn(runScrape);
  const pollScrape = useServerFn(pollScrapeRun);
  const aVideo = useServerFn(analyzeVideo);
  const startComments = useServerFn(startCommentsAnalysis);
  const pollComments = useServerFn(pollCommentsAnalysis);

  const q = useQuery({
    queryKey: ["project", projectId],
    queryFn: () => get({ data: { id: projectId } }),
  });

  const [scraping, setScraping] = useState(false);
  const [count, setCount] = useState(30);
  const [days, setDays] = useState<"1" | "7" | "30">("7");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [modal, setModal] = useState<AnalysisModal>(null);

  const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

  const onScrape = async () => {
    setScraping(true);
    const chosenDays = Number(days) as 1 | 7 | 30;
    try {
      const { runId: runRowId } = await scrape({
        data: { projectId, resultsPerPage: count, days: chosenDays },
      });
      toast.message("Scrape started", { description: "Running in the background…" });

      // Poll up to ~8 minutes
      const deadline = Date.now() + 8 * 60 * 1000;
      while (Date.now() < deadline) {
        await sleep(5000);
        const s = await pollScrape({ data: { runRowId, days: chosenDays } });
        if (s.status === "completed") {
          toast.success(`Scraped ${s.videoCount} videos`);
          q.refetch();
          return;
        }
        if (s.status === "failed") {
          toast.error(s.error || "Scrape failed");
          q.refetch();
          return;
        }
        // still running — refresh runs panel
        q.refetch();
      }
      toast.error("Scrape is taking longer than expected. Check back shortly.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Scrape failed");
    } finally {
      setScraping(false);
    }
  };

  const onAnalyzeVideo = async (videoId: string, caption: string) => {
    setBusyId(videoId + ":v");
    setModal({ kind: "video", title: caption || "Video analysis", loading: true, data: null });
    try {
      const res = await aVideo({ data: { videoId } });
      setModal({ kind: "video", title: caption || "Video analysis", loading: false, data: JSON.parse(res.analysisJson) });
      q.refetch();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Analysis failed");
      setModal(null);
    } finally {
      setBusyId(null);
    }
  };

  const onAnalyzeComments = async (videoId: string, caption: string) => {
    setBusyId(videoId + ":c");
    setModal({ kind: "comments", title: caption || "Comments analysis", loading: true, data: null });
    try {
      const start = await startComments({ data: { videoId } });
      if (start.status === "completed") {
        // Insufficient-data shortcut — fetch latest video row via project refetch then read
        const fresh = await pollComments({ data: { videoId } });
        setModal({
          kind: "comments",
          title: caption || "Comments analysis",
          loading: false,
          data: fresh.analysisJson ? JSON.parse(fresh.analysisJson) : null,
        });
        q.refetch();
        return;
      }

      const deadline = Date.now() + 6 * 60 * 1000;
      while (Date.now() < deadline) {
        await sleep(5000);
        const s = await pollComments({ data: { videoId } });
        if (s.status === "completed") {
          setModal({
            kind: "comments",
            title: caption || "Comments analysis",
            loading: false,
            data: s.analysisJson ? JSON.parse(s.analysisJson) : null,
          });
          q.refetch();
          return;
        }
        if (s.status === "failed") {
          toast.error(s.error || "Comments analysis failed");
          setModal(null);
          return;
        }
      }
      toast.error("Comments analysis is taking longer than expected. Try again shortly.");
      setModal(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Comments analysis failed");
      setModal(null);
    } finally {
      setBusyId(null);
    }
  };

  if (q.isLoading) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (q.error) return <p className="text-sm text-destructive">Failed to load project.</p>;

  const project = q.data!.project;
  const videos = q.data!.videos;
  const runs = q.data!.runs;

  const totalPlays = videos.reduce((sum: number, v: any) => sum + (v.plays ?? 0), 0);
  const totalLikes = videos.reduce((sum: number, v: any) => sum + (v.likes ?? 0), 0);
  const avgPlays = videos.length > 0 ? Math.round(totalPlays / videos.length) : 0;

  return (
    <div className="space-y-6">
      <div>
        <Link to="/dashboard" className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="mr-1 h-4 w-4" /> Back to projects
        </Link>
      </div>

      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{project.name}</h1>
          {project.niche ? <p className="text-sm text-muted-foreground">{project.niche}</p> : null}
          <div className="mt-3 flex flex-wrap gap-1">
            {(project.keywords ?? []).map((k: string) => (
              <Badge key={`k-${k}`} variant="secondary">{k}</Badge>
            ))}
            {(project.hashtags ?? []).map((h: string) => (
              <Badge key={`h-${h}`}>#{h}</Badge>
            ))}
          </div>
        </div>
        <div className="flex items-end gap-2">
          <div>
            <Label htmlFor="count" className="text-xs text-muted-foreground">Videos to scrape</Label>
            <Input
              id="count"
              type="number"
              min={1}
              max={1000}
              value={count}
              onChange={(e) => setCount(Math.max(1, Math.min(1000, Number(e.target.value) || 1)))}
              className="w-28"
              disabled={scraping}
            />
          </div>
          <div>
            <Label htmlFor="days" className="text-xs text-muted-foreground">Posted within</Label>
            <Select value={days} onValueChange={(v) => setDays(v as "1" | "7" | "30")} disabled={scraping}>
              <SelectTrigger id="days" className="w-36">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="1">Last 24 hours</SelectItem>
                <SelectItem value="7">Last 7 days</SelectItem>
                <SelectItem value="30">Last 30 days</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <Button onClick={onScrape} disabled={scraping}>
            <RefreshCw className={`mr-2 h-4 w-4 ${scraping ? "animate-spin" : ""}`} />
            {scraping ? "Scraping…" : "Run scrape"}
          </Button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Videos" value={String(videos.length)} />
        <Stat label="Total plays" value={fmt(totalPlays)} />
        <Stat label="Avg plays" value={fmt(avgPlays)} />
      </div>

      {runs.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Recent runs</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2 text-sm">
              {runs.map((r: any) => (
                <div key={r.id} className="flex items-center justify-between border-b border-border py-2 last:border-0">
                  <div>
                    <Badge variant={r.status === "completed" ? "default" : r.status === "failed" ? "destructive" : "secondary"}>
                      {r.status}
                    </Badge>
                    <span className="ml-3 text-muted-foreground">
                      {new Date(r.started_at).toLocaleString()}
                    </span>
                  </div>
                  <div className="text-muted-foreground">
                    {r.video_count} videos{r.error ? ` · ${r.error.slice(0, 80)}` : ""}
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Videos (latest first)</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {videos.length === 0 ? (
            <div className="p-8 text-center text-sm text-muted-foreground">
              No videos yet. Run a scrape to pull the latest TikToks.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Video</TableHead>
                    <TableHead>Author</TableHead>
                    <TableHead className="text-right"><Play className="ml-auto h-4 w-4" /></TableHead>
                    <TableHead className="text-right"><Heart className="ml-auto h-4 w-4" /></TableHead>
                    <TableHead className="text-right"><MessageCircle className="ml-auto h-4 w-4" /></TableHead>
                    <TableHead className="text-right"><Share2 className="ml-auto h-4 w-4" /></TableHead>
                    <TableHead className="text-right">
                      <span className="inline-flex items-center gap-1"><Flame className="h-4 w-4" /> Virality</span>
                    </TableHead>
                    <TableHead>Posted</TableHead>
                    <TableHead>Scraped</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {videos.map((v: any) => {
                    const score = viralityScore(v);
                    return (
                      <TableRow key={v.id}>
                        <TableCell className="max-w-xs">
                          <div className="flex items-center gap-3">
                            {v.thumbnail_url ? (
                              <img
                                src={v.thumbnail_url}
                                alt=""
                                className="h-14 w-10 flex-shrink-0 rounded object-cover"
                                loading="lazy"
                              />
                            ) : (
                              <div className="h-14 w-10 flex-shrink-0 rounded bg-muted" />
                            )}
                            <div className="min-w-0">
                              <p className="line-clamp-2 text-sm">{v.caption ?? "—"}</p>
                              {v.tiktok_url ? (
                                <a
                                  href={v.tiktok_url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="mt-1 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                                >
                                  Open <ExternalLink className="h-3 w-3" />
                                </a>
                              ) : null}
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground">@{v.author_username ?? "—"}</TableCell>
                        <TableCell className="text-right tabular-nums">{fmt(v.plays)}</TableCell>
                        <TableCell className="text-right tabular-nums">{fmt(v.likes)}</TableCell>
                        <TableCell className="text-right tabular-nums">{fmt(v.comments_count)}</TableCell>
                        <TableCell className="text-right tabular-nums">{fmt(v.shares)}</TableCell>
                        <TableCell className="text-right">
                          <span className={`inline-block rounded px-2 py-0.5 text-xs font-medium tabular-nums ${vsTone(score)}`}>
                            {score.toFixed(1)}
                          </span>
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                          {fmtDate(v.posted_at)}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                          {fmtDate(v.scraped_at)}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => onAnalyzeVideo(v.id, v.caption ?? "")}
                              disabled={busyId === v.id + ":v"}
                            >
                              <Sparkles className="mr-1 h-3.5 w-3.5" />
                              {busyId === v.id + ":v" ? "…" : "Video"}
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => onAnalyzeComments(v.id, v.caption ?? "")}
                              disabled={busyId === v.id + ":c"}
                            >
                              <MessagesSquare className="mr-1 h-3.5 w-3.5" />
                              {busyId === v.id + ":c" ? "…" : "Comments"}
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={!!modal} onOpenChange={(open) => !open && setModal(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {modal?.kind === "video" ? "Video analysis" : "Comments analysis"}
            </DialogTitle>
            <DialogDescription className="line-clamp-2">{modal?.title}</DialogDescription>
          </DialogHeader>
          {modal?.loading ? (
            <p className="text-sm text-muted-foreground">Analyzing… this can take 1–3 minutes for comments.</p>
          ) : modal?.data ? (
            <div className="max-h-[65vh] overflow-auto pr-2">
              <AnalysisView data={modal.data} />
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <Card>
      <CardContent className="py-6">
        <p className="text-sm text-muted-foreground">{label}</p>
        <p className="mt-1 text-2xl font-bold">{value}</p>
      </CardContent>
    </Card>
  );
}
