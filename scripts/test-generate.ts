// Usage : npm run test:generate -- "ton prompt" 2 9:16   (durée en s, format 16:9 | 9:16 | 1:1 | 4:3)
// Charge .env.local (HF_TOKEN, HF_SPACE_ID), génère une vidéo et la sauvegarde en test-output.mp4.
import { writeFile } from "node:fs/promises";
import type { Aspect } from "../lib/formats";
import { generateVideo, getProvider, ProviderError, QuotaExceededError } from "../lib/providers";

async function main() {
  const prompt = process.argv[2] ?? "A white cat with sunglasses on a surfboard, tropical beach, cinematic";
  const durationS = Number(process.argv[3] ?? 2);
  const aspect = (process.argv[4] ?? "16:9") as Aspect;

  console.log(`Provider : ${getProvider().name}`);
  console.log(`Space    : ${process.env.HF_SPACE_ID ?? "(HF_SPACE_ID manquant)"}`);
  console.log(`Prompt   : ${prompt} (${durationS}s, ${aspect})`);

  const started = Date.now();
  const { videoUrl } = await generateVideo(prompt, durationS, aspect);
  console.log(`OK en ${Math.round((Date.now() - started) / 1000)} s`);
  console.log(`URL      : ${videoUrl}`);

  const headers: Record<string, string> = {};
  const host = new URL(videoUrl).hostname;
  if (process.env.HF_TOKEN && (host.endsWith(".hf.space") || host.endsWith("huggingface.co"))) {
    headers.Authorization = `Bearer ${process.env.HF_TOKEN}`;
  }
  const res = await fetch(videoUrl, { headers });
  if (!res.ok) throw new Error(`Téléchargement impossible (${res.status})`);
  const buf = Buffer.from(await res.arrayBuffer());
  await writeFile("test-output.mp4", buf);
  console.log(`Sauvegardé : test-output.mp4 (${(buf.length / 1024 / 1024).toFixed(1)} Mo)`);
}

main().catch((err) => {
  if (err instanceof QuotaExceededError) {
    console.error(`QUOTA épuisé : ${err.message}`);
  } else if (err instanceof ProviderError) {
    console.error(`ProviderError [${err.provider}] : ${err.message}`);
  } else {
    console.error(err);
  }
  process.exit(1);
});
