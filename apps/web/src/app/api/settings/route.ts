import { getDb } from "@/lib/db";
import { jsonError } from "@/lib/http";
import { engineHealth } from "@/lib/math/engine";
import { listOllamaModels, ProviderConfig } from "@/lib/llm/providers";
import { getProviderConfig, publicProviderConfig, saveProviderConfig } from "@/lib/settings";

export async function GET() {
  const cfg = getProviderConfig(getDb());
  const [ollamaModels, engine] = await Promise.all([
    listOllamaModels(cfg.provider === "ollama" ? cfg.baseUrl : undefined).catch(() => []),
    engineHealth(),
  ]);
  return Response.json({ config: publicProviderConfig(cfg), ollamaModels, engine });
}

export async function PUT(req: Request) {
  const db = getDb();
  const body = (await req.json().catch(() => null)) as (ProviderConfig & { keepKey?: boolean }) | null;
  if (!body) return jsonError("Missing settings.");
  const current = getProviderConfig(db);
  // An empty key field means "keep the saved key" for the same provider.
  const apiKey = body.apiKey?.trim() || (body.provider === current.provider ? current.apiKey : undefined);
  const next = ProviderConfig.safeParse({
    provider: body.provider,
    model: body.model?.trim(),
    visionModel: body.visionModel?.trim() || undefined,
    gradingModel: body.gradingModel?.trim() || undefined,
    baseUrl: body.baseUrl?.trim() || undefined,
    apiKey,
    thinkEffort: body.thinkEffort || undefined,
  });
  if (!next.success) return jsonError("Check the provider, model and URL fields.");
  saveProviderConfig(db, next.data);
  return Response.json({ config: publicProviderConfig(next.data) });
}
