import { rankHits } from "@/domain/hits";
import crypto from "node:crypto";
import { computeAnalyticsSummary } from "@/domain/analytics";
import { composeAdaptiveChapters } from "@/domain/story-composer";
import { AuthSession, SubjectType, WRAPPED_YEAR, WrappedReport } from "@/domain/types";
import { generatePersonalizedNarrative, reuseVoice, voiceMentions } from "@/infrastructure/ai/personalizer";
import {
  computeNarrativeFingerprint,
  computeSourceFingerprint,
  deduplicateGeneration,
  readCachedReport,
  BUILD_TAG,
  isWithinSoftTtl,
  writeCachedReport,
  readBundle,
  writeCachedShareCardPng,
  readCachedShareCardPng,
} from "@/infrastructure/cache/wrapped-cache";
import {
  datasetAccess,
  getGalleryDatasetConfig,
  upsertShareCardToDataset,
} from "@/infrastructure/dataset/gallery-client";
import { selectPersonaHuggy } from "@/domain/huggy-catalog";
import { buildGalleryRecordV2, isRecordV2, needsGalleryResync } from "@/domain/record";
import { readDatasetSubjectState } from "@/infrastructure/dataset/record-store";
import {
  extractHub2026Activity,
  HandleNotFoundError,
} from "@/infrastructure/hf-hub/client";
import { generateShareCardAssets } from "@/infrastructure/render/share-card";
import { hubQuotaWait } from "@/infrastructure/hf-hub/quota";
import { generationGate, ServerBusyError } from "@/infrastructure/runtime/gate";
import { singleton } from "@/infrastructure/runtime/singleton";

export class ForbiddenWrappedAccessError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ForbiddenWrappedAccessError";
  }
}

export class InvalidSubjectError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidSubjectError";
  }
}

export interface GenerateWrappedCommand {
  session: AuthSession;
  mode: "individual" | "organization";
  organizationHandle?: string;
  requestedUsername?: string;
  forceRefresh?: boolean;
  syncGallery?: boolean;
  timeZone?: string;
}

/** A forced refresh re-reads the Hub at most this often per subject (the Hub quota is shared by everyone). */
const FORCED_REFRESH_MS = process.env.NODE_ENV === "production" ? 2 * 60_000 : 0;
const HUB_BUSY = "So many people are unwrapping that Hugging Face asked us to slow down. Your turn comes in a few minutes.";
/** Hub requests of a heavy profile: quiet profiles use about 6, busy ones 25 to 45. */
const HUB_COST = { api: 60, pages: 2 };

/** The model writes for one subject at most this often a day, whatever changes in between. */
const AI_WRITES_PER_DAY = 4;
const aiWrites = singleton("ai-writes", () => new Map<string, number[]>());

function mayAskModel(subject: string): boolean {
  const since = Date.now() - 24 * 60 * 60_000;
  const recent = (aiWrites.get(subject) ?? []).filter((t) => t > since);
  if (recent.length >= AI_WRITES_PER_DAY) return false;
  if (aiWrites.size > 20_000) aiWrites.clear();
  aiWrites.set(subject, [...recent, Date.now()]);
  return true;
}

/** The model's lines from before: from this server's cache, or from the dataset after a restart. */
async function earlierVoice(cache: WrappedReport | null, subjectType: SubjectType, handle: string) {
  if (cache && cache.narrative.source !== "deterministic_fallback") return { key: cache.narrativeFingerprint, voice: cache.narrative };
  const state = await readDatasetSubjectState(datasetAccess(), subjectType, handle);
  const v = state.ok && isRecordV2(state.record) ? state.record.voice : null;
  return v ? { key: v.key, voice: { ...v.lines, source: "ai" as const, modelId: v.model ?? undefined, mentions: v.mentions } } : null;
}

/** Puts a finished report's card on the wall, from the cached PNG when there is one. */
async function publishCard(report: WrappedReport): Promise<boolean> {
  const { subjectType, profile, sourceFingerprint } = report;
  let png = await readCachedShareCardPng(subjectType, profile.handle, "portrait", sourceFingerprint);
  if (!png) {
    png = (await generateShareCardAssets({ report, format: "portrait" })).png;
    await writeCachedShareCardPng(subjectType, profile.handle, "portrait", sourceFingerprint, png);
  }
  return upsertShareCardToDataset({ handle: profile.handle, subjectType, pngBuffer: png, record: buildGalleryRecordV2(report) }).synced;
}

export async function executeGenerateWrapped(
  cmd: GenerateWrappedCommand,
): Promise<WrappedReport> {
  // Enforce strict individual privacy isolation
  if (cmd.mode === "individual") {
    if (
      cmd.requestedUsername &&
      cmd.requestedUsername.trim().toLowerCase() !==
        cmd.session.username.toLowerCase()
    ) {
      throw new ForbiddenWrappedAccessError(
        "Personal Wrapped is strictly restricted to your own authenticated Hugging Face account.",
      );
    }
  } else if (!cmd.organizationHandle) {
    throw new InvalidSubjectError(
      "An organization handle is required to generate an Organization Wrapped.",
    );
  }

  const subjectType: SubjectType =
    cmd.mode === "organization" ? "organization" : "user";
  const targetHandle =
    subjectType === "organization"
      ? cmd.organizationHandle!.trim().replace(/^@/, "")
      : cmd.session.username;

  const timeZone = cmd.timeZone ?? "UTC";
  const wallCfg = getGalleryDatasetConfig();
  const toWall = cmd.syncGallery !== false && !!wallCfg.datasetId && wallCfg.writeEnabled;
  // A request that may publish never joins one that may not (it would come back unpublished).
  const dedupeKey = `${subjectType}:${targetHandle.toLowerCase()}:${timeZone}:${toWall}`;

  return deduplicateGeneration(dedupeKey, async () => {
    const existingCache = await readCachedReport(subjectType, targetHandle);

    const sameZone = (existingCache?.timeZone ?? "UTC") === timeZone;
    if (existingCache && sameZone && !cmd.forceRefresh && isWithinSoftTtl(existingCache)) {
      // A pending wall sync needs no new Hub data: the report and its card are here.
      if (toWall && !existingCache.gallerySynced) {
        const gallerySynced = await publishCard(existingCache).catch(() => false);
        if (gallerySynced) await writeCachedReport({ ...existingCache, gallerySynced });
        return { ...existingCache, gallerySynced, cached: true };
      }
      return { ...existingCache, cached: true };
    }

    return generationGate().run(async () => {
      // Fetch live verified data from Hugging Face Hub
      // Security invariant: never pass user token or allow private repos for organizations
      let bundle;
      try {
        bundle = await readBundle(
          subjectType,
          targetHandle,
          () => {
            // Do not start what the shared Hub quota cannot finish.
            const wait = hubQuotaWait(HUB_COST);
            if (wait > 0) throw new ServerBusyError(wait, HUB_BUSY);
            return extractHub2026Activity({ handle: targetHandle, subjectType, includePrivateForOwner: false });
          },
          cmd.forceRefresh ? FORCED_REFRESH_MS : undefined,
        );
      } catch (err) {
        if (err instanceof HandleNotFoundError) {
          if (subjectType === "organization") {
            throw new InvalidSubjectError(
              `"${targetHandle}" is not a valid public Hugging Face organization.`,
            );
          }
          throw err;
        }
        // Graceful resilience: if Hub API fails transiently and we have a cached report, serve it with a notice
        if (existingCache) {
          return {
            ...existingCache,
            cached: true,
          };
        }
        // Ran into the Hub limit halfway: say when to come back instead of a generic error.
        const wait = err instanceof ServerBusyError ? 0 : hubQuotaWait(HUB_COST);
        if (wait > 0) throw new ServerBusyError(wait, HUB_BUSY);
        throw err;
      }

      const fingerprint = computeSourceFingerprint(bundle, timeZone);

      // If underlying Hub data & template/AI versions are unchanged, reuse AI narrative & PNG!
      if (existingCache && existingCache.sourceFingerprint === fingerprint) {
        let gallerySynced = existingCache.gallerySynced;
        // Re-sync when never synced, OR the wall does not show this run (no v2
        // record, v1 row only, or another run_id), so the wall always shows the
        // latest card. The dataset state is in memory (wall-store.ts).
        if (
          toWall &&
          (!gallerySynced ||
            needsGalleryResync(existingCache, await readDatasetSubjectState(datasetAccess(), subjectType, bundle.profile.handle)))
        ) {
          gallerySynced = await publishCard(existingCache).catch(() => false);
        }

        const refreshed: WrappedReport = {
          ...existingCache,
          generatedAt: new Date().toISOString(),
          cached: true,
          gallerySynced,
        };
        await writeCachedReport(refreshed);
        return refreshed;
      }

      // Fresh deterministic analytics -> AI personalization -> Adaptive chapters
      const analytics = computeAnalyticsSummary({
        profile: bundle.profile,
        createdModels: bundle.createdModels,
        createdDatasets: bundle.createdDatasets,
        createdSpaces: bundle.createdSpaces,
        maintainedRepos: bundle.maintainedRepos,
        orgRepos: bundle.orgRepos,
        orgWorkCounts: bundle.orgWorkCounts,
        likesGiven: bundle.likesGiven,
        papers: bundle.papers,
        collections2026: bundle.collections2026,
        kernels2026: bundle.kernels2026,
        social2026: bundle.social2026,
        actionTimes: bundle.actionTimes,
        sourceHealth: bundle.sourceHealth,
        timeZone,
      });

      // The same story keeps the same words (and costs no inference).
      const narrativeFingerprint = computeNarrativeFingerprint({
        bundle,
        personaId: selectPersonaHuggy(bundle.profile, analytics).id,
        chronotypeId: analytics.temporal.chronotype?.id ?? null,
        busiestMonth: analytics.temporal.busiestMonth?.monthName ?? null,
        hitId: rankHits(analytics, 1)[0]?.id ?? null,
      });
      const repos = new Set([...bundle.createdModels, ...bundle.createdDatasets, ...bundle.createdSpaces, ...bundle.maintainedRepos, ...(bundle.orgRepos ?? [])].map((r) => r.name));
      const earlier = await earlierVoice(existingCache, subjectType, bundle.profile.handle);
      let narrative =
        earlier && (earlier.key === narrativeFingerprint || !mayAskModel(`${subjectType}:${targetHandle.toLowerCase()}`))
          ? reuseVoice(earlier.voice, bundle.profile, analytics, repos)
          : await generatePersonalizedNarrative({
              profile: bundle.profile,
              analytics,
            });
      // The model did not answer: the words they already know are better than new built-in ones.
      if (earlier && narrative.source === "deterministic_fallback") narrative = reuseVoice(earlier.voice, bundle.profile, analytics, repos);
      if (narrative.source === "ai") narrative.mentions ??= voiceMentions(narrative, repos);

      const chapters = composeAdaptiveChapters(
        bundle.profile,
        analytics,
        narrative,
      );

      const report: WrappedReport = {
        id: crypto.randomUUID(),
        year: WRAPPED_YEAR,
        subjectType,
        profile: bundle.profile,
        analytics,
        narrative,
        chapters,
        sourceHealth: bundle.sourceHealth,
        sourceFingerprint: fingerprint,
        narrativeFingerprint,
        buildTag: BUILD_TAG,
        timeZone,
        generatedAt: new Date().toISOString(),
        cached: false,
        gallerySynced: false,
      };

      // Render the portrait card and queue it for the wall. A card that cannot be
      // rendered or queued must not discard the story.
      if (toWall) report.gallerySynced = await publishCard(report).catch(() => false);

      await writeCachedReport(report);
      return report;
    });
  });
}
