import { NextResponse } from "next/server";
import { createPrediction } from "@/lib/replicate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MODEL_VERSION = process.env.REPLICATE_MODEL_VERSION || "instantx/instantid:PLEASE_SET_VERSION";

const EMOTIONS = [
  "confidence",
  "visionary genius",
  "focused determination",
  "calm elite leader",
] as const;

const ANGLES = ["front", "three-quarter", "side", "low angle power"] as const;

function buildPrompt(emotion: string, angle: string) {
  return [
    "Ultra-realistic 8K DSLR portrait photo of the same person,",
    `emotion: ${emotion}, subtle expression,`,
    `camera angle: ${angle},`,
    "cinematic lighting, dramatic contrast, razor-sharp details, glossy but natural skin texture,",
    "minimalist background, shallow depth-of-field, soft bokeh, elite futuristic premium aesthetic,",
    "color grading: teal and orange tones, filmic dynamic range,",
    "no cartoon, no distortion, no over-processing, realistic proportions",
  ].join(" ");
}

const NEGATIVE = [
  "cartoon, cgi, 3d render, over-processed, blurry, duplicated face, deformed,",
  "mouth artifacts, extra fingers, extra teeth, watermark, text, logo, frame",
].join(" ");

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const identityUrls: string[] = Array.isArray(body.identityUrls) ? body.identityUrls : [];
  const numPerEmotion: number = Math.max(1, Math.min(3, Number(body.numPerEmotion) || 2));

  if (!identityUrls.length) {
    return NextResponse.json({ error: "identityUrls is required" }, { status: 400 });
  }

  if (!MODEL_VERSION || MODEL_VERSION.includes("PLEASE_SET_VERSION")) {
    return NextResponse.json(
      { error: "Server missing REPLICATE_MODEL_VERSION env. Set to instant-id or ip-adapter model version." },
      { status: 500 }
    );
  }

  const faceUrl = identityUrls[0];

  const tasks: Array<{ id: string; meta: { emotion: string; angle: string; seed: number } }> = [];

  for (const emotion of EMOTIONS) {
    for (const angle of ANGLES) {
      for (let i = 0; i < numPerEmotion; i++) {
        const seed = Math.floor(Math.random() * 10_000_000);
        const input: Record<string, unknown> = {
          prompt: buildPrompt(emotion, angle),
          negative_prompt: NEGATIVE,
          face_image: faceUrl,
          num_inference_steps: 28,
          guidance_scale: 3.5,
          width: 1024,
          height: 1344,
          scheduler: "Euler a",
          seed,
        };
        // Fire-and-return prediction metadata
        // Note: We do not await all to finish; client will poll statuses
        // eslint-disable-next-line no-await-in-loop
        const prediction = await createPrediction(MODEL_VERSION, input);
        tasks.push({ id: prediction.id, meta: { emotion, angle, seed } });
      }
    }
  }

  return NextResponse.json({ predictions: tasks });
}
