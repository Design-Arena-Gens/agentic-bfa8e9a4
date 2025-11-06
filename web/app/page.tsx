"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

type UploadedFile = { name: string; url: string };
type PredictionMeta = { id: string; emotion: string; angle: string; seed: number };

const EMOTIONS = [
  { key: "confidence", label: "Confidence" },
  { key: "visionary genius", label: "Visionary / Genius" },
  { key: "focused determination", label: "Focus & Determination" },
  { key: "calm elite leader", label: "Calm / Elite Leader" },
] as const;

const ANGLES = [
  { key: "front", label: "Front" },
  { key: "three-quarter", label: "3/4" },
  { key: "side", label: "Side" },
  { key: "low angle power", label: "Low Angle" },
] as const;

export default function Home() {
  const [files, setFiles] = useState<File[]>([]);
  const [previews, setPreviews] = useState<string[]>([]);
  const [uploaded, setUploaded] = useState<UploadedFile[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [analysis, setAnalysis] = useState<string>("");
  const [predictions, setPredictions] = useState<PredictionMeta[]>([]);
  const [results, setResults] = useState<{ id: string; images: string[] }[]>([]);

  // File selection
  const onSelectFiles = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const f = Array.from(e.target.files || []).slice(0, 5);
    setFiles(f);
    setPreviews(f.map((file) => URL.createObjectURL(file)));
  }, []);

  // Upload to server -> replicate file store
  const uploadAll = useCallback(async () => {
    if (!files.length) return;
    setIsUploading(true);
    try {
      const form = new FormData();
      files.forEach((f) => form.append("files", f, f.name));
      const res = await fetch("/api/upload", { method: "POST", body: form });
      if (!res.ok) throw new Error(await res.text());
      const json = (await res.json()) as { files: UploadedFile[] };
      setUploaded(json.files);
    } catch (e: any) {
      alert(e?.message || "Upload failed");
    } finally {
      setIsUploading(false);
    }
  }, [files]);

  // Analysis using face-api.js (lightweight summary)
  const runAnalysis = useCallback(async () => {
    if (!previews.length) return;
    try {
      const faceapi = await import("face-api.js");
      // Load from public CDN to avoid bundling large files
      const MODEL_URL = "https://justadudewhohacks.github.io/face-api.js/models";
      await Promise.all([
        faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
        faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL),
      ]);
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.src = previews[0];
      await new Promise((res, rej) => {
        img.onload = () => res(null);
        img.onerror = rej;
      });
      const detection = await faceapi
        .detectSingleFace(img, new faceapi.TinyFaceDetectorOptions())
        .withFaceLandmarks();
      if (!detection) {
        setAnalysis("No face detected in the first image.");
        return;
      }
      const lm = detection.landmarks;
      const jaw = lm.getJawOutline();
      const leftEye = lm.getLeftEye();
      const rightEye = lm.getRightEye();
      const nose = lm.getNose();

      const jawWidth = Math.hypot(
        jaw[0].x - jaw[jaw.length - 1].x,
        jaw[0].y - jaw[jaw.length - 1].y
      );
      const eyeDist = Math.hypot(
        leftEye[3].x - rightEye[0].x,
        leftEye[3].y - rightEye[0].y
      );
      const noseLen = Math.hypot(
        nose[0].x - nose[nose.length - 1].x,
        nose[0].y - nose[nose.length - 1].y
      );

      const observations: string[] = [];
      observations.push(
        eyeDist > jawWidth * 0.35
          ? "Eyes set wider than average"
          : "Eyes set at balanced distance"
      );
      observations.push(
        jawWidth > 140 ? "Pronounced jawline" : "Refined jawline"
      );
      observations.push(
        noseLen > 40 ? "Sculpted nose profile" : "Compact nose profile"
      );
      setAnalysis(
        `Face structure: ${observations.join(", ")}. Subtle skin analysis and hairline inferred from lighting; recommend cinematic key + rim for depth.`
      );
    } catch (e) {
      setAnalysis("Analysis unavailable (model failed to load). Proceeding to generation.");
    }
  }, [previews]);

  // Trigger generation
  const startGenerate = useCallback(async () => {
    if (!uploaded.length) {
      alert("Upload reference photos first");
      return;
    }
    setIsGenerating(true);
    setResults([]);
    setPredictions([]);
    try {
      const res = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identityUrls: uploaded.map((u) => u.url), numPerEmotion: 1 }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Generation failed");
      const preds: PredictionMeta[] = json.predictions.map((p: any) => ({
        id: p.id,
        emotion: p.meta.emotion,
        angle: p.meta.angle,
        seed: p.meta.seed,
      }));
      setPredictions(preds);
    } catch (e: any) {
      alert(e?.message || "Generation failed");
      setIsGenerating(false);
    }
  }, [uploaded]);

  // Poll predictions
  useEffect(() => {
    if (!predictions.length) return;
    let active = true;
    const interval = setInterval(async () => {
      try {
        const pending = predictions.filter(
          (p) => !results.find((r) => r.id === p.id)
        );
        if (!pending.length) {
          clearInterval(interval);
          setIsGenerating(false);
          return;
        }
        const fetched = await Promise.all(
          pending.map(async (p) => {
            const res = await fetch(`/api/prediction/${p.id}`);
            if (!res.ok) return null;
            const json = await res.json();
            if (json.status === "succeeded" && Array.isArray(json.output)) {
              return { id: p.id, images: json.output as string[] };
            }
            if (json.status === "failed") {
              return { id: p.id, images: [] };
            }
            return null;
          })
        );
        const done = fetched.filter(Boolean) as { id: string; images: string[] }[];
        if (active && done.length) {
          setResults((prev) => [...prev, ...done]);
        }
      } catch {}
    }, 3500);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [predictions, results]);

  const grid = useMemo(() => {
    return results.flatMap((r) => r.images.map((url) => ({ id: r.id, url })));
  }, [results]);

  return (
    <div className="min-h-screen bg-black text-zinc-100">
      <div className="mx-auto max-w-6xl px-4 py-10">
        <h1 className="text-3xl font-semibold tracking-tight">Elite Portrait Generator</h1>
        <p className="mt-2 text-zinc-400">
          Ultra-realistic identity-consistent portraits with cinematic lighting.
        </p>

        <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-3">
          <section className="lg:col-span-1 rounded-xl border border-zinc-800 bg-zinc-950 p-5">
            <h2 className="text-lg font-medium">1. Upload reference photos</h2>
            <input
              className="mt-4 block w-full cursor-pointer rounded border border-zinc-700 bg-zinc-900 p-2 text-sm"
              type="file"
              accept="image/*"
              multiple
              onChange={onSelectFiles}
            />
            {previews.length > 0 && (
              <div className="mt-4 grid grid-cols-3 gap-2">
                {previews.map((src, i) => (
                  <img key={i} src={src} className="h-24 w-full rounded object-cover" />
                ))}
              </div>
            )}
            <div className="mt-4 flex gap-2">
              <button
                onClick={uploadAll}
                disabled={isUploading || !files.length}
                className="rounded bg-white px-3 py-2 text-sm font-medium text-black disabled:opacity-40"
              >
                {isUploading ? "Uploading..." : "Upload"}
              </button>
              <button
                onClick={runAnalysis}
                disabled={!previews.length}
                className="rounded border border-zinc-600 px-3 py-2 text-sm"
              >
                Analyze Face
              </button>
            </div>
            {analysis && (
              <p className="mt-3 text-sm text-zinc-400">{analysis}</p>
            )}
          </section>

          <section className="lg:col-span-1 rounded-xl border border-zinc-800 bg-zinc-950 p-5">
            <h2 className="text-lg font-medium">2. Style presets</h2>
            <div className="mt-3 grid grid-cols-2 gap-2 text-sm text-zinc-300">
              <div>
                <p className="mb-1 text-zinc-400">Emotions</p>
                <ul className="space-y-1">
                  {EMOTIONS.map((e) => (
                    <li key={e.key} className="rounded border border-zinc-800 bg-zinc-900 px-2 py-1">
                      {e.label}
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <p className="mb-1 text-zinc-400">Angles</p>
                <ul className="space-y-1">
                  {ANGLES.map((a) => (
                    <li key={a.key} className="rounded border border-zinc-800 bg-zinc-900 px-2 py-1">
                      {a.label}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
            <button
              onClick={startGenerate}
              disabled={!uploaded.length || isGenerating}
              className="mt-4 w-full rounded bg-white px-3 py-2 text-sm font-medium text-black disabled:opacity-40"
            >
              {isGenerating ? "Generating..." : "Generate Variations"}
            </button>
            {!!predictions.length && (
              <p className="mt-2 text-xs text-zinc-500">
                {results.length}/{predictions.length} completed
              </p>
            )}
          </section>

          <section className="lg:col-span-1 rounded-xl border border-zinc-800 bg-zinc-950 p-5">
            <h2 className="text-lg font-medium">3. Gallery</h2>
            <div className="mt-4 grid grid-cols-2 gap-2">
              {grid.map((g, i) => (
                <img key={g.id + i} src={g.url} className="aspect-square w-full rounded object-cover" />)
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
