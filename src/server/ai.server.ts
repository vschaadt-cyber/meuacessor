import { createAnthropic } from "@ai-sdk/anthropic";
import { generateText } from "ai";

/**
 * Acesso à IA (Claude, da Anthropic). Opcional: sem ANTHROPIC_API_KEY,
 * `aiEnabled()` é falso e o app segue só com regras e histórico.
 */
export const AI_MODEL = process.env.ANTHROPIC_MODEL || "claude-haiku-5-5";

export function aiEnabled(): boolean {
  return !!process.env.ANTHROPIC_API_KEY;
}

export async function askText(
  prompt: string,
  opts: { system?: string; maxOutputTokens?: number } = {},
): Promise<string> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error("IA desligada: configure ANTHROPIC_API_KEY.");
  const anthropic = createAnthropic({ apiKey });
  const { text } = await generateText({
    model: anthropic(AI_MODEL),
    system: opts.system,
    prompt,
    maxOutputTokens: opts.maxOutputTokens ?? 1024,
  });
  return text;
}
