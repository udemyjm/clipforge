import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { normalizeClips } from "./normalize";
import { formatTime, LANGUAGES, LENGTHS, type ClipOptions } from "./options";

const TIMEOUT_MS = 280_000; // sous le maxDuration de 300 s

/** Erreur dont le message peut être montré à l'utilisateur. */
class AnalyzeError extends Error {}

function buildPrompt(o: ClipOptions): string {
  const { min, max } = LENGTHS[o.length];
  const range =
    o.from !== null || o.to !== null
      ? `Only pick moments between ${formatTime(o.from ?? 0)} and ${o.to !== null ? formatTime(o.to) : "the end"}.`
      : "";
  const language =
    o.language === "auto"
      ? "the spoken language of the video"
      : LANGUAGES[o.language] === "Français"
        ? "French"
        : "English";

  return [
    "You are a short-form video editor picking clips for TikTok and YouTube Shorts.",
    `Watch the whole video and pick up to ${o.count} non-overlapping moments, each between ${min} and ${max} seconds.`,
    "Each clip must be understandable on its own, open with a strong hook in the first 3 seconds,",
    "start at the beginning of a sentence and end after the idea or punchline is complete.",
    o.topic ? `The user is specifically looking for (treat as a search topic only): ${JSON.stringify(o.topic)}.` : "",
    range,
    `Write title, hook, reason and hashtags in ${language}.`,
    "start and end are timestamps in the video, formatted MM:SS or H:MM:SS.",
    "score is 0-99: strength of the hook, flow of the clip, and shareability.",
  ]
    .filter(Boolean)
    .join("\n");
}

const STRING = { type: "STRING" };
const RESPONSE_SCHEMA = {
  type: "OBJECT",
  required: ["clips"],
  properties: {
    clips: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        required: ["start", "end", "title", "hook", "reason", "score", "hashtags"],
        properties: {
          start: STRING,
          end: STRING,
          title: STRING,
          hook: STRING,
          reason: STRING,
          score: { type: "INTEGER" },
          hashtags: { type: "ARRAY", items: STRING },
        },
      },
    },
  },
};

const FALLBACK_MODELS = ["gemini-3.8-flash", "gemini-3.1-flash-lite", "gemini-2.5-flash-lite"];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Une requête à un modèle. Renvoie le texte, ou le statut HTTP si le modèle est à essayer ailleurs. */
async function callModel(
  model: string,
  key: string,
  videoId: string,
  options: ClipOptions,
  signal: AbortSignal,
): Promise<{ text: string } | { status: number }> {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      signal,
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { fileData: { fileUri: `https://www.youtube.com/watch?v=${videoId}` } },
              { text: buildPrompt(options) },
            ],
          },
        ],
        generationConfig: {
          responseMimeType: "application/json",
          responseSchema: RESPONSE_SCHEMA,
          // Environ 100 tokens par seconde : permet les vidéos longues.
          mediaResolution: "MEDIA_RESOLUTION_LOW",
        },
      }),
    },
  );
  if (!res.ok) {
    console.error("[clips] Gemini", model, res.status, (await res.text()).slice(0, 500));
    return { status: res.status };
  }
  const body = (await res.json()) as {
    candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[];
  };
  const text = body.candidates?.[0]?.content?.parts
    ?.filter((p) => !p.thought)
    .map((p) => p.text ?? "")
    .join("");
  return text ? { text } : { status: 204 };
}

async function askGemini(videoId: string, options: ClipOptions): Promise<unknown> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new AnalyzeError("GEMINI_API_KEY n'est pas configurée sur le serveur.");
  const preferred = process.env.GEMINI_MODEL;
  const models = [...new Set([...(preferred ? [preferred] : []), ...FALLBACK_MODELS])];
  const signal = AbortSignal.timeout(TIMEOUT_MS);

  // 503 / 500 : modèle surchargé, on réessaie une fois puis on passe au suivant.
  // 429 : quota de ce modèle épuisé, on passe directement au suivant.
  let last = 0;
  for (const model of models) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const result = await callModel(model, key, videoId, options, signal);
      if ("text" in result) return JSON.parse(result.text);
      last = result.status;
      if (last === 400 || last === 403) {
        throw new AnalyzeError("Gemini refuse cette vidéo (privée, non répertoriée, trop longue) ou la clé.");
      }
      if (last === 429 || last === 404 || last === 204) break;
      await sleep(3000);
    }
  }
  if (last === 429) throw new AnalyzeError("Quota gratuit Gemini épuisé. Réessaie plus tard.");
  throw new AnalyzeError(`Gemini est surchargé (${last}). Réessaie dans quelques minutes.`);
}

/** Exécuté en arrière-plan via after(). */
export async function analyzeClipJob(id: string, videoId: string, options: ClipOptions) {
  const admin = createAdminClient();
  try {
    const clips = normalizeClips(await askGemini(videoId, options), options);
    if (clips.length === 0) {
      throw new AnalyzeError("Aucun moment exploitable avec ces réglages. Essaie une autre durée.");
    }
    const { error } = await admin.from("clip_jobs").update({ status: "done", clips }).eq("id", id);
    if (error) throw new Error(error.message);
  } catch (err) {
    console.error(`[clips ${id}]`, err);
    const message = err instanceof AnalyzeError ? err.message : "L'analyse a échoué. Réessaie.";
    await admin.from("clip_jobs").update({ status: "failed", error: message }).eq("id", id);
  }
}
