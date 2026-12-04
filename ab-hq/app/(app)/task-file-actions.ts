"use server";

import { getSupabase } from "@/lib/supabase";

// Files attached to a task (Andy, 2026-12-04: "an associate sent me a draft
// motion to review… where does the document go?"). They live in a PRIVATE
// storage bucket, one folder per task: `<taskId>/<fileId>__<name>`, so no
// table or migration is needed. The browser uploads straight to storage with
// a one-time signed URL (no Vercel body-size cap); /api/task-files/<task>/<file>
// serves them only behind the passcode. Nothing deletes them automatically:
// Andy removes them himself.

const BUCKET = "task-files";
const MAX_BYTES = 50 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface TaskFile {
  id: string;
  name: string;
  size: number | null;
  addedAt: string | null;
  href: string;
}

async function ensureBucket() {
  const sb = getSupabase();
  const { data } = await sb.storage.getBucket(BUCKET);
  if (data) return;
  await sb.storage.createBucket(BUCKET, { public: false, fileSizeLimit: "50MB" });
}

/** Storage keys allow a limited character set: keep letters, digits and simple punctuation. */
function safeName(name: string): string {
  const cleaned = name.trim().replace(/\s+/g, "_").replace(/[^A-Za-z0-9._()\-]/g, "_").replace(/_+/g, "_");
  return (cleaned || "file").slice(-120);
}

function toFile(taskId: string, key: string, size: number | null, addedAt: string | null): TaskFile | null {
  const m = key.match(/^([0-9a-f-]{36})__(.+)$/);
  if (!m) return null;
  return { id: m[1], name: m[2].replace(/_/g, " "), size, addedAt, href: `/api/task-files/${taskId}/${m[1]}` };
}

export async function listTaskFiles(taskId: string): Promise<{ ok: boolean; files: TaskFile[]; error?: string }> {
  if (!UUID.test(taskId)) return { ok: false, files: [] };
  const { data, error } = await getSupabase()
    .storage.from(BUCKET)
    .list(taskId, { limit: 100, sortBy: { column: "created_at", order: "asc" } });
  // A missing bucket just means nothing has been attached yet.
  if (error) return { ok: true, files: [] };
  const files = (data ?? [])
    .map((o) => toFile(taskId, o.name, (o.metadata as { size?: number } | null)?.size ?? null, o.created_at ?? null))
    .filter((f): f is TaskFile => !!f);
  return { ok: true, files };
}

export async function startTaskFileUpload(
  taskId: string,
  name: string,
  size: number
): Promise<{ ok: boolean; error?: string; uploadUrl?: string; file?: TaskFile }> {
  if (!UUID.test(taskId)) return { ok: false, error: "Save the task first." };
  if (size > MAX_BYTES) return { ok: false, error: `${name} is over 50 MB.` };
  const sb = getSupabase();
  const id = crypto.randomUUID();
  const key = `${id}__${safeName(name)}`;
  const path = `${taskId}/${key}`;
  let res = await sb.storage.from(BUCKET).createSignedUploadUrl(path);
  if (res.error) {
    await ensureBucket();
    res = await sb.storage.from(BUCKET).createSignedUploadUrl(path);
  }
  if (res.error || !res.data) return { ok: false, error: res.error?.message ?? "Upload couldn't start." };
  return { ok: true, uploadUrl: res.data.signedUrl, file: toFile(taskId, key, size, new Date().toISOString())! };
}

export async function removeTaskFile(taskId: string, fileId: string): Promise<{ ok: boolean; error?: string }> {
  if (!UUID.test(taskId) || !UUID.test(fileId)) return { ok: false, error: "Not found." };
  const sb = getSupabase();
  const { data } = await sb.storage.from(BUCKET).list(taskId, { search: fileId, limit: 5 });
  const hit = (data ?? []).find((o) => o.name.startsWith(`${fileId}__`));
  if (!hit) return { ok: false, error: "That file is already gone." };
  const { error } = await sb.storage.from(BUCKET).remove([`${taskId}/${hit.name}`]);
  return { ok: !error, error: error?.message };
}
