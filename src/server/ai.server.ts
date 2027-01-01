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

/** Pergunta sobre uma foto (JPEG em base64). A foto não é guardada. */
export async function askAboutImage(
  prompt: string,
  jpegBase64: string,
): Promise<string> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error("IA desligada: configure ANTHROPIC_API_KEY.");
  const { text } = await generateText({
    model: createAnthropic({ apiKey })(AI_MODEL),
    maxOutputTokens: 16_000,
    abortSignal: AbortSignal.timeout(90_000),
    messages: [
      {
        role: "user",
        content: [
          { type: "image", image: jpegBase64, mediaType: "image/jpeg" },
          { type: "text", text: prompt },
        ],
      },
    ],
  });
  return text;
}
