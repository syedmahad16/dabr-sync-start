/**
 * Reads the text of a PDF in the browser. pdfjs-dist is imported only when a PDF
 * is actually read, so it never enters the server-rendering bundle, and its web
 * worker is served from the app itself (no third-party CDN).
 */
export async function extractTextFromPdf(file: File): Promise<string> {
  const pdfjs = await import("pdfjs-dist");
  const worker = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;

  const loadingTask = pdfjs.getDocument({ data: await file.arrayBuffer() });
  try {
    const pdf = await loadingTask.promise;
    const pages: string[] = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const content = await page.getTextContent();
      const strings = content.items.map((item) => ("str" in item ? item.str : "")).filter(Boolean);
      pages.push(strings.join(" "));
    }
    return pages.join("\n\n");
  } finally {
    // Frees the worker and the document.
    await loadingTask.destroy();
  }
}
