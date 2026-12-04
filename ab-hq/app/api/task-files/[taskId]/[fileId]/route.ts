import { getSupabase } from "@/lib/supabase";

// Serves a task's attached file from the private bucket. The middleware has
// already required a valid session; this only hands out a short-lived signed
// URL. The address has no file extension on purpose (see note images).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function GET(_req: Request, { params }: { params: Promise<{ taskId: string; fileId: string }> }) {
  const { taskId, fileId } = await params;
  if (!UUID.test(taskId) || !UUID.test(fileId)) return new Response("Not found", { status: 404 });
  const bucket = getSupabase().storage.from("task-files");
  const { data: list } = await bucket.list(taskId, { search: fileId, limit: 5 });
  const hit = (list ?? []).find((o) => o.name.startsWith(`${fileId}__`));
  if (!hit) return new Response("Not found", { status: 404 });
  const { data, error } = await bucket.createSignedUrl(`${taskId}/${hit.name}`, 600);
  if (error || !data) return new Response("Not found", { status: 404 });
  return new Response(null, { status: 302, headers: { Location: data.signedUrl, "Cache-Control": "private, no-store" } });
}
