import { NextResponse } from "next/server";
import { after } from "next/server";
import { Client } from "@gradio/client";
import { generateVideo } from "@/lib/providers";

// ROUTE TEMPORAIRE DE DIAGNOSTIC : à supprimer après usage. Protégée par DEBUG_KEY.
//   ?k=KEY&q=mots        -> cherche des Spaces (par likes) et indique leur matériel
//   ?k=KEY&spaces=a/b,c/d -> matériel et état de ces Spaces
//   ?k=KEY&probe=a/b     -> décrit l'API du Space ; avec &endpoint=/x&payload={json}&wait=60 lance un job
export const maxDuration = 300;
export const dynamic = "force-dynamic";

type Msg = {
  type?: string;
  stage?: string;
  position?: number;
  eta?: number;
  message?: string;
  data?: unknown;
};
type ApiInfo = {
  named_endpoints?: Record<
    string,
    { parameters?: { parameter_name?: string; parameter_default?: unknown }[] }
  >;
};
type SpaceInfo = {
  likes?: number;
  sdk?: string;
  lastModified?: string;
  runtime?: { stage?: string; hardware?: { current?: string | null; requested?: string | null } };
};

export async function GET(request: Request) {
  const key = process.env.DEBUG_KEY;
  const params = new URL(request.url).searchParams;
  if (!key || params.get("k") !== key) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }

  if (params.get("run") === "provider") {
    const t = Date.now();
    const sec = () => ((Date.now() - t) / 1000).toFixed(1);
    if (params.get("bg") === "1") {
      after(async () => {
        try {
          const r = await generateVideo("a baby cat", 2);
          console.log(`[debug-provider/after] OK en ${sec()} s ${r.videoUrl.slice(0, 60)}`);
        } catch (e) {
          console.log(`[debug-provider/after] ECHEC après ${sec()} s : ${e instanceof Error ? e.message : String(e)}`);
        }
      });
      return NextResponse.json({ started: true });
    }
    try {
      const r = await generateVideo("a baby cat", 2);
      return NextResponse.json({ ok: true, seconds: sec(), url: r.videoUrl.slice(0, 80) });
    } catch (e) {
      return NextResponse.json({ ok: false, seconds: sec(), error: e instanceof Error ? e.message : String(e) });
    }
  }

  const t0 = Date.now();
  const timeline: string[] = [];
  const log = (s: string) => timeline.push(`${((Date.now() - t0) / 1000).toFixed(1)} s : ${s}`);
  const token = process.env.HF_TOKEN ?? "";
  const headers = { Authorization: `Bearer ${token}` };
  const out: Record<string, unknown> = {};

  try {
    // 1. Recherche et matériel des Spaces.
    const ids = (params.get("spaces") ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const q = params.get("q");
    if (q) {
      const search = new URLSearchParams({ search: q, sort: "likes", direction: "-1", limit: "15" });
      const res = await fetch(`https://huggingface.co/api/spaces?${search}`, { headers });
      const list = (await res.json().catch(() => [])) as { id?: string }[];
      for (const s of Array.isArray(list) ? list : []) if (s.id) ids.push(s.id);
      log(`recherche « ${q} » : ${ids.length} Spaces`);
    }
    if (ids.length > 0) {
      out.spaces = await Promise.all(
        ids.slice(0, 20).map(async (id) => {
          const r = await fetch(`https://huggingface.co/api/spaces/${id}`, { headers });
          const j = (await r.json().catch(() => ({}))) as SpaceInfo;
          return {
            id,
            http: r.status,
            stage: j.runtime?.stage,
            hardware: j.runtime?.hardware?.current,
            requested: j.runtime?.hardware?.requested,
            likes: j.likes,
            modifie: j.lastModified?.slice(0, 10),
          };
        }),
      );
    }

    // 2. Description de l'API d'un Space et, si demandé, un job observé message par message.
    const probe = params.get("probe");
    if (probe) {
      const hfToken = token as `hf_${string}`;
      const options = { hf_token: hfToken, token: hfToken };
      const client = await Client.connect(probe, options);
      log(`connexion à ${probe} ok`);

      const viewApi = (client as unknown as { view_api?: () => Promise<unknown> }).view_api;
      const info = viewApi ? ((await viewApi.call(client)) as ApiInfo) : undefined;
      out.endpoints = Object.fromEntries(
        Object.entries(info?.named_endpoints ?? {}).map(([name, endpoint]) => [
          name,
          (endpoint.parameters ?? []).map(
            (p) => `${p.parameter_name}=${JSON.stringify(p.parameter_default)}`,
          ),
        ]),
      );
      log("description de l'API lue");

      const endpoint = params.get("endpoint");
      const payloadRaw = params.get("payload");
      if (endpoint && payloadRaw) {
        const payload = JSON.parse(payloadRaw) as Record<string, unknown>;
        const waitS = Math.min(100, Math.max(5, Number(params.get("wait") ?? 60)));
        const job = client.submit(endpoint, payload) as unknown as AsyncIterable<Msg> & {
          cancel?: () => unknown;
        };
        log("submit() appelé");

        const iterator = job[Symbol.asyncIterator]();
        const deadline = Date.now() + waitS * 1000;
        while (Date.now() < deadline) {
          const next = await Promise.race([
            iterator.next(),
            new Promise<"timeout">((resolve) => setTimeout(() => resolve("timeout"), deadline - Date.now())),
          ]);
          if (next === "timeout") {
            log(`AUCUN résultat après ${waitS} s`);
            break;
          }
          if (next.done) {
            log("flux terminé");
            break;
          }
          const m = next.value;
          log(
            [
              `message ${m.type ?? "?"}`,
              m.stage ? `stage=${m.stage}` : "",
              m.position !== undefined ? `position=${m.position}` : "",
              m.eta !== undefined ? `eta=${Math.round(m.eta)}` : "",
              m.message ? `message=${String(m.message).slice(0, 200)}` : "",
              m.type === "data" ? `data=${JSON.stringify(m.data).slice(0, 300)}` : "",
            ]
              .filter(Boolean)
              .join(" "),
          );
          if (m.type === "data") break;
        }
        try {
          await Promise.resolve(job.cancel?.());
          log("job annulé (sans effet s'il était terminé)");
        } catch {
          /* ignore */
        }
      }
    }
  } catch (err) {
    log(`ERREUR : ${err instanceof Error ? err.message : JSON.stringify(err)}`);
  }

  return NextResponse.json({ ...out, timeline });
}
