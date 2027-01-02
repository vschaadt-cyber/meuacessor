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

/**
 * Chave só para ler a foto das notinhas: liga a foto sem mandar os lançamentos do banco
 * para a classificação por IA, que depende de ANTHROPIC_API_KEY.
 */
const photoKey = () =>
  process.env.RECEIPTS_AI_KEY || process.env.ANTHROPIC_API_KEY;

export function photoAiEnabled(): boolean {
  return !!photoKey();
}

/** Pergunta sobre uma foto (JPEG em base64). A foto não é guardada. */
export async function askAboutImage(
  prompt: string,
  jpegBase64: string,
): Promise<string> {
  const apiKey = photoKey();
  if (!apiKey) throw new Error("IA desligada: configure RECEIPTS_AI_KEY.");
  if (!apiKey.startsWith("sk-ant-"))
    return askGemini(apiKey, prompt, jpegBase64);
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

/** Chave do Google em RECEIPTS_AI_KEY: a foto é lida pelo Gemini. */
async function askGemini(
  apiKey: string,
  prompt: string,
  jpegBase64: string,
): Promise<string> {
  const model = process.env.RECEIPTS_AI_MODEL || "gemini-3.8-flash";
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
      signal: AbortSignal.timeout(90_000),
      body: JSON.stringify({
        contents: [
          {
            role: "user",
            parts: [
              { inlineData: { mimeType: "image/jpeg", data: jpegBase64 } },
              { text: prompt },
            ],
          },
        ],
        generationConfig: { responseMimeType: "application/json" },
      }),
    },
  );
  if (!res.ok) throw new Error(`Gemini respondeu ${res.status}`);
  const body = (await res.json()) as {
    candidates?: {
      content?: { parts?: { text?: string; thought?: boolean }[] };
    }[];
  };
  return (body.candidates?.[0]?.content?.parts ?? [])
    .filter((p) => !p.thought)
    .map((p) => p.text ?? "")
    .join("");
}
