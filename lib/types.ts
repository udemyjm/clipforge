import type { Tables } from "@/lib/database.types";

export type JobStatus = "queued" | "processing" | "done" | "failed";

export type Job = Tables<"video_jobs"> & {
  /** URL signée (1 h), présente uniquement pour les jobs terminés. */
  video_url: string | null;
};
