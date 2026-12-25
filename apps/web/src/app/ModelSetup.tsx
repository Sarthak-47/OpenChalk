"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { OllamaSetup } from "./settings/OllamaSetup";
import { postJson } from "@/lib/client";
import { useDesktop } from "@/lib/desktop";

/** On the home page of the desktop app: get the model ready right here, one button at a time. */
export function ModelSetup({ problem, local }: { problem: string; local: boolean }) {
  const app = useDesktop();
  const router = useRouter();

  async function use(model?: string) {
    const { config, ollamaModels } = (await fetch("/api/settings").then((r) => r.json())) as { config: { model: string }; ollamaModels: string[] };
    const has = (m: string) => ollamaModels.includes(m) || ollamaModels.includes(`${m}:latest`);
    // Whatever is there already is better than nothing.
    const next = model ?? (has(config.model) ? undefined : ollamaModels[0]);
    if (next && next !== config.model) await postJson("/api/settings", { ...config, model: next }, "PUT");
    router.refresh();
  }

  if (!app || !local)
    return (
      <p className="notice warn small">
        {problem} Making notes and quizzes, and the tutor, need a model. <Link href="/settings">Set one up</Link>
      </p>
    );
  return (
    <div className="stack">
      <p className="small">Making notes and quizzes, and the tutor, need an AI model on this computer. You can add your material meanwhile.</p>
      <OllamaSetup app={app} onChange={(model) => void use(model).catch(() => router.refresh())} />
      <p className="small muted">Would you rather use an online service with your own key? <Link href="/settings">Choose one in Settings</Link>.</p>
    </div>
  );
}
