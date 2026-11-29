import { notFound } from "next/navigation";
import CaseFileClient from "@/app/components/CaseFileClient";
import { getCaseFile } from "@/lib/case-file";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const file = await getCaseFile(id).catch(() => null);
  return { title: file ? `${file.matter.name} · AB HQ` : "Case · AB HQ" };
}

/** The case file: everything that happened on one case, on one wide page. */
export default async function CaseFilePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const file = await getCaseFile(id);
  if (!file) notFound();
  return <CaseFileClient key={id} file={file} />;
}
