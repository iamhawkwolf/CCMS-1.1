"use client";
// A file input that checks the size in the browser, before anything is sent. Too big: a message under the field, the form is
// not submitted, and everything typed stays where it is.
import { useState } from "react";

export function SizedFileInput({ maxBytes, ...rest }: { maxBytes: number } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "type" | "onChange" | "maxLength">) {
  const [problem, setProblem] = useState("");
  return (
    <>
      <input
        {...rest}
        type="file"
        onChange={(e) => {
          const f = e.currentTarget.files?.[0];
          const msg = f && f.size > maxBytes ? `That file is over ${Math.round(maxBytes / 1024 / 1024)} MB (it is ${(f.size / 1024 / 1024).toFixed(1)} MB). Send a smaller one, or split it.` : "";
          e.currentTarget.setCustomValidity(msg);
          setProblem(msg);
        }}
      />
      {problem && <p role="alert" className="mt-1 text-sm" style={{ color: "var(--red, #dc2626)" }}>{problem}</p>}
    </>
  );
}
