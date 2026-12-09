import { NextResponse } from "next/server";
import { Client } from "@gradio/client";

// ROUTE TEMPORAIRE DE DIAGNOSTIC : à supprimer après usage. Protégée par DEBUG_KEY.
export const maxDuration = 120;
export const dynamic = "force-dynamic";

type Msg = { type?: string; stage?: string; position?: number; eta?: number; message?: string };
type ApiInfo = {
  named_endpoints?: Record<
    string,
    { parameters?: { parameter_name?: string; parameter_default?: unknown }[] }
  >;
};

export async function GET(request: Request) {
  const key = process.env.DEBUG_KEY;
  if (!key || new URL(request.url).searchParams.get("k") !== key) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }

  const t0 = Date.now();
  const timeline: string[] = [];
  const log = (s: string) => timeline.push(`${((Date.now() - t0) / 1000).toFixed(1)} s : ${s}`);
  const out: Record<string, unknown> = {
    node: process.version,
    eventSourceGlobal: typeof (globalThis as { EventSource?: unknown }).EventSource,
    spaceId: process.env.HF_SPACE_ID,
    extraParams: process.env.HF_EXTRA_PARAMS,
  };

  const spaceId = process.env.HF_SPACE_ID ?? "";
  const token = process.env.HF_TOKEN ?? "";

  try {
    // 1. État du Space et du compte, tels que le serveur les voit (sans afficher le token).
    const headers = { Authorization: `Bearer ${token}` };
    const spaceRes = await fetch(`https://huggingface.co/api/spaces/${spaceId}`, { headers });
    const space = (await spaceRes.json().catch(() => ({}))) as {
      runtime?: { stage?: string; hardware?: { current?: string | null; requested?: string | null } };
      sdk?: string;
      error?: string;
    };
    out.space = {
      httpStatus: spaceRes.status,
      stage: space.runtime?.stage,
      hardware: space.runtime?.hardware,
      sdk: space.sdk,
      error: space.error,
    };
    const whoRes = await fetch("https://huggingface.co/api/whoami-v2", { headers });
    const who = (await whoRes.json().catch(() => ({}))) as {
      isPro?: boolean;
      auth?: { accessToken?: { role?: string } };
    };
    out.account = { httpStatus: whoRes.status, isPro: who.isPro, tokenRole: who.auth?.accessToken?.role };
    log("état du Space et du compte lus");

    // 2. Connexion et description de l'API.
    const hfToken = token as `hf_${string}`;
    const options = { hf_token: hfToken, token: hfToken };
    const client = await Client.connect(spaceId, options);
    log("connexion au Space ok");

    const viewApi = (client as unknown as { view_api?: () => Promise<unknown> }).view_api;
    const info = viewApi ? ((await viewApi.call(client)) as ApiInfo) : undefined;
    out.endpoints = Object.fromEntries(
      Object.entries(info?.named_endpoints ?? {}).map(([name, endpoint]) => [
        name,
        (endpoint.parameters ?? []).map((p) => `${p.parameter_name}=${JSON.stringify(p.parameter_default)}`),
      ]),
    );
    log("description de l'API lue");

    // 3. Plus petit job possible, en observant chaque message pendant 70 s maximum.
    const payload = { prompt: "a cat walking", width: 512, height: 512, num_frames: 25, num_inference_steps: 20 };
    const job = client.submit("/generate_video", payload) as unknown as AsyncIterable<Msg> & {
      cancel?: () => unknown;
    };
    log("submit() appelé");

    const iterator = job[Symbol.asyncIterator]();
    const deadline = Date.now() + 70_000;
    while (Date.now() < deadline) {
      const next = await Promise.race([
        iterator.next(),
        new Promise<"timeout">((resolve) => setTimeout(() => resolve("timeout"), deadline - Date.now())),
      ]);
      if (next === "timeout") {
        log("AUCUN message reçu avant la fin du délai");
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
        ]
          .filter(Boolean)
          .join(" "),
      );
      if (m.type === "data") break;
    }
    try {
      await Promise.resolve(job.cancel?.());
      log("job annulé");
    } catch {
      /* ignore */
    }
  } catch (err) {
    log(`ERREUR : ${err instanceof Error ? err.message : JSON.stringify(err)}`);
  }

  return NextResponse.json({ ...out, timeline });
}
