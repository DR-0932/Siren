import "dotenv/config";
import OpenAI from "openai";
import { SYSTEM_PROMPT } from "./prompts";

const apiKey = process.env.DEEPSEEK_API_KEY ?? process.env.DEEPSEEK_API;

if (!apiKey) {
  throw new Error(
    "Missing DeepSeek API key. Set DEEPSEEK_API_KEY in apps/agent/.env.",
  );
}

const openai = new OpenAI({
  baseURL: "https://api.deepseek.com",
  apiKey,
});

export async function generateResume(input: unknown) {
  const res = await openai.chat.completions.create({
    model: "deepseek-flash", // or "deepseek-v4-pro" for higher quality
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: JSON.stringify(input) },
    ],
  });

  const content = res.choices[0]?.message.content;
  if (!content) {
    throw new Error("DeepSeek returned an empty response");
  }

  return JSON.parse(content);
}
