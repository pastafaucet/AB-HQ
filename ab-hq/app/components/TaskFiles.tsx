"use client";

import { useEffect, useRef, useState, type DragEvent } from "react";
import { listTaskFiles, removeTaskFile, startTaskFileUpload, type TaskFile } from "@/app/(app)/task-file-actions";

function fmtSize(n: number | null): string {
  if (n == null) return "";
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/** Files attached to a task: drop them here (from Outlook or the desktop) or pick them. */
export default function TaskFiles({ taskId }: { taskId: string }) {
  const [files, setFiles] = useState<TaskFile[] | null>(null);
  const [uploading, setUploading] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const pick = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let live = true;
    listTaskFiles(taskId).then((r) => live && setFiles(r.files));
    return () => {
      live = false;
    };
  }, [taskId]);

  async function upload(list: FileList | File[]) {
    setError(null);
    for (const f of Array.from(list)) {
      setUploading((u) => [...u, f.name]);
      try {
        const r = await startTaskFileUpload(taskId, f.name, f.size);
        if (!r.ok || !r.uploadUrl || !r.file) throw new Error(r.error ?? "Upload couldn't start.");
        const put = await fetch(r.uploadUrl, {
          method: "PUT",
          headers: { "content-type": f.type || "application/octet-stream" },
          body: f,
        });
        if (!put.ok) throw new Error(put.status === 413 ? `${f.name} is over 50 MB.` : `${f.name} didn't upload. Try again.`);
        setFiles((prev) => [...(prev ?? []), r.file!]);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Upload failed.");
      } finally {
        setUploading((u) => u.filter((n) => n !== f.name));
      }
    }
  }

  async function remove(f: TaskFile) {
    if (!window.confirm(`Remove ${f.name} from this task?`)) return;
    setFiles((prev) => prev?.filter((x) => x.id !== f.id) ?? prev);
    const r = await removeTaskFile(taskId, f.id);
    if (!r.ok) setError(r.error ?? "Couldn't remove it.");
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setOver(false);
    if (e.dataTransfer.files?.length) upload(e.dataTransfer.files);
  }

  return (
    <div
      className={`drawer-field task-files${over ? " is-over" : ""}`}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          setOver(true);
        }
      }}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop}
    >
      <div className="drawer-label">FILES {files && files.length > 0 ? `· ${files.length}` : ""}</div>
      {files?.map((f) => (
        <div key={f.id} className="task-file">
          <a href={f.href} target="_blank" rel="noreferrer" className="task-file-name" title="Open">
            📎 {f.name}
          </a>
          <span className="task-file-size">{fmtSize(f.size)}</span>
          <button type="button" className="task-file-x" title="Remove from this task" onClick={() => remove(f)}>
            ✕
          </button>
        </div>
      ))}
      {uploading.map((n) => (
        <div key={n} className="task-file is-uploading">⋯ {n}</div>
      ))}
      <button type="button" className="task-file-drop" onClick={() => pick.current?.click()}>
        Drop a file here (from Outlook or your desktop), or click to choose
      </button>
      <input
        ref={pick}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          if (e.target.files?.length) upload(e.target.files);
          e.target.value = "";
        }}
      />
      {error && <div className="case-log-error">{error}</div>}
    </div>
  );
}
