import { NextResponse } from "next/server";
import { uploadFileToReplicate } from "@/lib/replicate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const form = await request.formData();
  const files: File[] = [];
  for (const [key, value] of form.entries()) {
    if (value instanceof File) {
      files.push(value);
    }
  }
  if (files.length === 0) {
    return NextResponse.json({ error: "No files provided" }, { status: 400 });
  }

  const uploads = await Promise.all(
    files.map(async (file, idx) => {
      const url = await uploadFileToReplicate(file, file.name || `image-${idx}.jpg`);
      return { name: file.name || `image-${idx}.jpg`, url };
    })
  );

  return NextResponse.json({ files: uploads });
}
