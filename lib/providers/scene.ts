// Les modèles d'image et de vidéo (Flux, Wan) comprennent surtout l'anglais : « chat qui court »
// donnait n'importe quoi (une porte). Gemini (clé gratuite déjà configurée) réécrit le texte en une scène
// anglaise précise. Si Gemini échoue, on garde le texte d'origine : la génération ne bloque jamais dessus.

const MODELS = ["gemini-3.8-flash", "gemini-3.1-flash-lite", "gemini-2.5-flash-lite"];
const TIMEOUT_MS = 8000;

const INSTRUCTION =
  "Rewrite the user's idea as ONE English sentence (max 40 words) describing a single visual scene for an AI " +
  "image and video generator: the subject, what it is doing (clear motion), the setting, the light. " +
  "The camera follows the subject so that it stays centered and fully in frame (never leaving the frame). " +
  "Keep the user's meaning exactly, add nothing unrelated, no quotes, no preamble. Output only the sentence.\n\nIdea: ";

const cache = new Map<string, string>();

export async function toEnglishScene(prompt: string): Promise<string> {
  const key = process.env.GEMINI_API_KEY;
  const wanted = prompt.trim();
  if (!key || !wanted) return wanted;
  const cached = cache.get(wanted);
  if (cached) return cached;

  const preferred = process.env.GEMINI_MODEL;
  const deadline = Date.now() + 12_000; // ne jamais retarder la génération de plus de 12 s
  for (const model of [...new Set([...(preferred ? [preferred] : []), ...MODELS])]) {
    if (Date.now() > deadline) break;
    try {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        signal: AbortSignal.timeout(TIMEOUT_MS),
        body: JSON.stringify({
          contents: [{ parts: [{ text: INSTRUCTION + wanted }] }],
          generationConfig: { temperature: 0.4, maxOutputTokens: 400 },
        }),
      });
      if (!res.ok) continue;
      const body = (await res.json()) as {
        candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[];
      };
      const text = body.candidates?.[0]?.content?.parts
        ?.filter((p) => !p.thought)
        .map((p) => p.text ?? "")
        .join("")
        .trim()
        .replace(/^["“]|["”]$/g, "");
      if (text) {
        cache.set(wanted, text);
        return text;
      }
    } catch (err) {
      console.warn("[scene] Gemini", model, "indisponible :", err instanceof Error ? err.message : err);
    }
  }
  console.warn("[scene] traduction impossible, texte d'origine utilisé");
  return wanted;
}
