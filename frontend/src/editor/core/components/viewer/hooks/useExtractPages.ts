import { useCallback } from "react";
import { useDocumentState, useRegistry } from "@embedpdf/core/react";
import { useActiveDocumentId } from "@editor/components/viewer/useActiveDocumentId";

/**
 * Builds a standalone PDF from pages of the open document, as the viewer
 * currently holds it. The result is never encrypted, so callers must check the
 * source document's permissions first.
 */
export function useExtractPages(): (pageRange: string) => Promise<Blob> {
  const { registry } = useRegistry();
  const document = useDocumentState(useActiveDocumentId() ?? "")?.document;

  return useCallback(
    async (pageRange: string) => {
      if (!registry || !document) throw new Error("No PDF document is open");
      const buffer = await registry
        .getEngine()
        .preparePrintDocument(document, { pageRange })
        .toPromise();
      return new Blob([buffer], { type: "application/pdf" });
    },
    [registry, document],
  );
}
