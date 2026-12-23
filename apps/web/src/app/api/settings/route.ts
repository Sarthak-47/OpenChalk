import { OFFERED } from "@/lib/edition";
import { getDb } from "@/lib/db";
import { jsonError } from "@/lib/http";
import { engineHealth } from "@/lib/math/engine";
import { providerInfo } from "@/lib/llm/catalog";
import { listOllamaModels, ProviderConfig } from "@/lib/llm/providers";
import { getProviderConfig, publicProviderConfig, saveProviderConfig } from "@/lib/settings";

export async function GET() {
  const cfg = getProviderConfig(getDb());
  const [ollamaModels, engine] = await Promise.all([
    OFFERED.includes("ollama") ? listOllamaModels(cfg.provider === "ollama" ? cfg.baseUrl : undefined).catch(() => []) : [],
    engineHealth(),
  ]);
  return Response.json({ config: publicProviderConfig(cfg), ollamaModels, engine });
}

export async function PUT(req: Request) {
  const db = getDb();
  const body = (await req.json().catch(() => null)) as (ProviderConfig & { keepKey?: boolean }) | null;
  if (!body) return jsonError("Missing settings.");
  const current = getProviderConfig(db);
  const baseUrl = body.baseUrl?.trim() || undefined;
  // An empty key field means "keep the saved key", but only for the same
  // provider at the same address: a key never follows a changed URL.
  const same = body.provider === current.provider && baseUrl === (current.baseUrl || undefined);
  const apiKey = body.apiKey?.trim() || (same ? current.apiKey : undefined);
  const next = ProviderConfig.safeParse({
    provider: body.provider,
    model: body.model?.trim(),
    visionModel: body.visionModel?.trim() || undefined,
    gradingModel: body.gradingModel?.trim() || undefined,
    baseUrl,
    apiKey,
    thinkEffort: body.thinkEffort || undefined,
    under18: body.under18,
  });
  if (!next.success) return jsonError("Check the provider, model and URL fields.");
  const to = providerInfo(next.data.provider);
  if (to.needsKey && next.data.under18 && !to.under18) return jsonError(`${to.label} is only for people who are 18 or over.`);
  saveProviderConfig(db, next.data);
  return Response.json({ config: publicProviderConfig(next.data) });
}
