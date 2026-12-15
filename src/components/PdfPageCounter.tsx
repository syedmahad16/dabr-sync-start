import { useRef, useState } from "react";

type PdfState =
  | { status: "idle"; fileName: string | null; pages: number | null; error: string | null }
  | { status: "loading"; fileName: string; pages: number | null; error: null }
  | { status: "done"; fileName: string; pages: number; error: null }
  | { status: "error"; fileName: string; pages: null; error: string };

const IDLE: PdfState = { status: "idle", fileName: null, pages: null, error: null };

export function PdfPageCounter() {
  const [state, setState] = useState<PdfState>(IDLE);
  const inputRef = useRef<HTMLInputElement>(null);

  async function handleFile(file: File) {
    setState({ status: "loading", fileName: file.name, pages: null, error: null });
    try {
      // Browser-only: dynamic imports keep pdfjs-dist out of the SSR graph.
      const pdfjs = await import("pdfjs-dist");
      const worker = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
      pdfjs.GlobalWorkerOptions.workerSrc = worker.default;

      const data = new Uint8Array(await file.arrayBuffer());
      const loadingTask = pdfjs.getDocument({ data });
      const doc = await loadingTask.promise;
      const pages = doc.numPages;
      await loadingTask.destroy();
      setState({ status: "done", fileName: file.name, pages, error: null });
    } catch (error) {
      setState({
        status: "error",
        fileName: file.name,
        pages: null,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return (
    <div className="rounded-lg border border-border bg-card p-6 text-card-foreground">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold tracking-tight">PDF page count</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Parsed entirely in the browser with pdfjs-dist and its web worker. The file never leaves
            this tab.
          </p>
        </div>
        <span className="rounded-full border border-border px-2 py-0.5 font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
          client
        </span>
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <input
          ref={inputRef}
          type="file"
          accept="application/pdf,.pdf"
          className="sr-only"
          aria-label="Choose a PDF file"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void handleFile(file);
          }}
        />
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="inline-flex items-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
        >
          Choose PDF
        </button>
        {state.fileName ? (
          <span className="font-mono text-xs break-all text-muted-foreground">
            {state.fileName}
          </span>
        ) : (
          <span className="text-xs text-muted-foreground">No file selected</span>
        )}
      </div>

      <div className="mt-5 rounded-md border border-border bg-secondary/60 p-4">
        {state.status === "idle" ? (
          <p className="text-sm text-muted-foreground">Pick a PDF to count its pages.</p>
        ) : null}
        {state.status === "loading" ? (
          <p className="text-sm text-muted-foreground">Reading the document…</p>
        ) : null}
        {state.status === "done" ? (
          <p className="text-sm">
            <span data-testid="pdf-page-count" className="font-mono text-2xl font-medium">
              {state.pages}
            </span>
            <span className="ml-2 text-muted-foreground">
              {state.pages === 1 ? "page" : "pages"}
            </span>
          </p>
        ) : null}
        {state.status === "error" ? (
          <p className="text-sm text-destructive">Could not read that PDF: {state.error}</p>
        ) : null}
      </div>
    </div>
  );
}
