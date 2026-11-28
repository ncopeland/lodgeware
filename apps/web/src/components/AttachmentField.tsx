"use client";

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type DragEvent,
  type ChangeEvent,
} from "react";
import {
  CONTACT_ATTACH_ACCEPT,
  CONTACT_ATTACH_MAX_BYTES,
  CONTACT_ATTACH_MAX_FILES,
  CONTACT_ATTACH_MAX_TOTAL,
  resolveContentType,
} from "@/lib/contact-attachments";

type Props = {
  files: File[];
  onChange: (files: File[]) => void;
  hint?: string;
};

function fmtSize(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export function AttachmentField({ files, onChange, hint }: Props) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const zoneRef = useRef<HTMLDivElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [localErr, setLocalErr] = useState("");

  const merge = useCallback(
    (incoming: File[]) => {
      setLocalErr("");
      const next = [...files];
      let total = next.reduce((s, f) => s + f.size, 0);
      for (const f of incoming) {
        if (!f.size) continue;
        if (!resolveContentType(f)) {
          setLocalErr(`${f.name}: PDF, image, or Word only`);
          continue;
        }
        if (f.size > CONTACT_ATTACH_MAX_BYTES) {
          setLocalErr(`${f.name} is over 8 MB`);
          continue;
        }
        if (next.length >= CONTACT_ATTACH_MAX_FILES) {
          setLocalErr(`Max ${CONTACT_ATTACH_MAX_FILES} files`);
          break;
        }
        if (total + f.size > CONTACT_ATTACH_MAX_TOTAL) {
          setLocalErr("Total attachments over 12 MB");
          break;
        }
        // dedupe by name+size
        if (next.some((x) => x.name === f.name && x.size === f.size)) continue;
        next.push(f);
        total += f.size;
      }
      onChange(next);
    },
    [files, onChange]
  );

  const onPaste = useCallback(
    (ev: ClipboardEvent) => {
      const items = ev.clipboardData?.items;
      if (!items?.length) return;
      const pasted: File[] = [];
      for (const item of Array.from(items)) {
        if (item.kind !== "file") continue;
        const f = item.getAsFile();
        if (!f) continue;
        // Clipboard images often lack a name
        const named =
          f.name && f.name !== "image.png"
            ? f
            : new File(
                [f],
                `paste-${new Date().toISOString().replace(/[:.]/g, "-")}.${
                  (f.type.split("/")[1] || "png").replace("jpeg", "jpg")
                }`,
                { type: f.type || "image/png" }
              );
        pasted.push(named);
      }
      if (pasted.length) {
        ev.preventDefault();
        merge(pasted);
      }
    },
    [merge]
  );

  // Listen on window while zone (or form) is focused / always when mounted —
  // Ctrl+V anywhere on the contact card should work.
  useEffect(() => {
    const handler = (ev: ClipboardEvent) => onPaste(ev);
    window.addEventListener("paste", handler);
    return () => window.removeEventListener("paste", handler);
  }, [onPaste]);

  function onDrop(ev: DragEvent) {
    ev.preventDefault();
    setDragOver(false);
    merge(Array.from(ev.dataTransfer.files || []));
  }

  function onPick(ev: ChangeEvent<HTMLInputElement>) {
    merge(Array.from(ev.target.files || []));
    ev.target.value = "";
  }

  function removeAt(i: number) {
    onChange(files.filter((_, idx) => idx !== i));
  }

  return (
    <div className="attach-field">
      <div
        ref={zoneRef}
        className={`attach-zone${dragOver ? " is-drag" : ""}`}
        onDragEnter={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={onDrop}
        onClick={() => inputRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
      >
        <strong>Attachments</strong>
        <span className="muted tiny">
          {hint ||
            "PDF, images, or Word — drop, browse, or Ctrl+V a screenshot"}
        </span>
        <span className="muted tiny">
          Up to {CONTACT_ATTACH_MAX_FILES} files · 8 MB each · 12 MB total
        </span>
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          name="attachments"
          accept={CONTACT_ATTACH_ACCEPT}
          multiple
          hidden
          onChange={onPick}
        />
      </div>
      {files.length > 0 && (
        <ul className="attach-list">
          {files.map((f, i) => (
            <li key={`${f.name}-${f.size}-${i}`}>
              <span>
                {f.name}{" "}
                <span className="muted tiny">({fmtSize(f.size)})</span>
              </span>
              <button type="button" className="attach-remove" onClick={() => removeAt(i)}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      {localErr && <p className="form-status is-err">{localErr}</p>}
    </div>
  );
}
