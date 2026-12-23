import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { Menu } from "@mantine/core";
import { useSelectionCapability } from "@embedpdf/plugin-selection/react";
import { Icon } from "@editor/ui/Icon";
import { alert } from "@editor/components/toast";
import { useViewer } from "@editor/contexts/ViewerContext";
import { useViewerPageTool } from "@editor/contexts/viewer/ViewerPageTool";
import { usePolicyFileBadges } from "@editor/hooks/usePolicyFileBadges";
import { useExtractPages } from "@editor/components/viewer/hooks/useExtractPages";
import { downloadFileWithPolicy } from "@editor/services/exportWithPolicy";
import {
  PolicyBlockedError,
  assertFilesNotBlocked,
} from "@editor/services/policyFileGuard";
import { Z_INDEX_VIEWER_FLOATING_MENU } from "@editor/styles/zIndex";

interface PageContextMenuProps {
  fileId?: string | null;
  fileName: string;
  canCopy: boolean;
  canPrint: boolean;
  /** Must be false for encrypted documents: an extracted page loses the encryption. */
  canDownloadPage: boolean;
}

interface MenuAnchor {
  x: number;
  y: number;
  pageNumber: number;
}

/**
 * Right-click menu for the page under the cursor. SelectionAPIBridge handles the
 * same event to suppress the browser menu and select the word under the cursor.
 * TextSelectionMenu.css hides the text toolbar while this menu is open, since
 * both would sit on top of that word.
 */
export function PageContextMenu({
  fileId,
  fileName,
  canCopy,
  canPrint,
  canDownloadPage,
}: PageContextMenuProps) {
  const { t } = useTranslation();
  const { printActions, selectionActions } = useViewer();
  const { provides: selection } = useSelectionCapability();
  const extractPages = useExtractPages();
  const policyFileBadges = usePolicyFileBadges();
  const policyEnforcing =
    !!fileId &&
    (policyFileBadges.get(fileId) ?? []).some((badge) => badge.enforcing);

  // A page tool such as the text editor brings its own right-click menu.
  const pageToolActive = useViewerPageTool() != null;

  const [opened, setOpened] = useState(false);
  const [anchor, setAnchor] = useState<MenuAnchor>({
    x: 0,
    y: 0,
    pageNumber: 1,
  });

  useEffect(() => {
    if (pageToolActive) return;
    const openAtCursor = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) return;
      const page = event.target.closest<HTMLElement>("[data-page-index]");
      if (!page) return;
      setAnchor({
        x: event.clientX,
        y: event.clientY,
        pageNumber: Number(page.dataset.pageIndex) + 1,
      });
      setOpened(true);
    };
    document.addEventListener("contextmenu", openAtCursor);
    return () => document.removeEventListener("contextmenu", openAtCursor);
  }, [pageToolActive]);

  // The menu is pinned to the screen, so scrolling would leave it over a
  // different page from the one it acts on.
  useEffect(() => {
    if (!opened) return;
    const close = () => setOpened(false);
    window.addEventListener("wheel", close, { passive: true });
    return () => window.removeEventListener("wheel", close);
  }, [opened]);

  const [hasSelection, setHasSelection] = useState(false);
  useEffect(
    () =>
      selection?.onSelectionChange((event) =>
        setHasSelection(!!event.selection),
      ),
    [selection],
  );

  const { pageNumber } = anchor;

  const copySelection = async () => {
    const copied = await selectionActions.copyToClipboard();
    alert({
      alertType: copied ? "neutral" : "error",
      title: copied
        ? t("common.copied", "Copied to clipboard")
        : t("common.copyFailed", "Copy failed"),
      durationMs: 2000,
    });
  };

  const downloadPage = async () => {
    try {
      assertFilesNotBlocked([fileId ?? undefined]);
      await downloadFileWithPolicy({
        data: await extractPages(String(pageNumber)),
        filename: `${fileName.replace(/\.pdf$/i, "")} (page ${pageNumber}).pdf`,
      });
    } catch (error) {
      console.error("[PageContextMenu] Page download failed", error);
      alert({
        alertType: "error",
        title: t(
          "viewer.pageMenu.downloadFailed",
          "Could not download the page",
        ),
        body: error instanceof PolicyBlockedError ? error.message : undefined,
      });
    }
  };

  // Portalled because the viewer is a containing block for fixed elements, which
  // would offset the anchor from the cursor.
  return createPortal(
    <Menu
      opened={opened}
      onChange={setOpened}
      position="bottom-start"
      offset={2}
      shadow="md"
      zIndex={Z_INDEX_VIEWER_FLOATING_MENU}
    >
      <Menu.Target>
        <span
          // Remounting makes the dropdown reposition when a second right-click
          // moves the anchor while the menu is open.
          key={`${anchor.x},${anchor.y}`}
          aria-hidden
          style={{
            position: "fixed",
            left: anchor.x,
            top: anchor.y,
            width: 0,
            height: 0,
          }}
        />
      </Menu.Target>
      <Menu.Dropdown data-page-context-menu>
        {hasSelection && (
          <>
            <Menu.Item
              leftSection={<Icon name="copy" size={16} />}
              disabled={!canCopy}
              onClick={() => void copySelection()}
            >
              {t("viewer.copyText", "Copy")}
            </Menu.Item>
            <Menu.Divider />
          </>
        )}
        <Menu.Item
          leftSection={<Icon name="printer" size={16} />}
          disabled={!canPrint || policyEnforcing}
          onClick={() => printActions.print(String(pageNumber))}
        >
          {t("viewer.pageMenu.printPage", "Print page {{page}}", {
            page: pageNumber,
          })}
        </Menu.Item>
        <Menu.Item
          leftSection={<Icon name="printer" size={16} />}
          disabled={!canPrint || policyEnforcing}
          onClick={() => printActions.print()}
        >
          {t("viewer.pageMenu.printDocument", "Print whole document")}
        </Menu.Item>
        <Menu.Divider />
        <Menu.Item
          leftSection={<Icon name="download" size={16} />}
          disabled={!canDownloadPage || policyEnforcing}
          onClick={() => void downloadPage()}
        >
          {t("viewer.pageMenu.downloadPage", "Download page {{page}}", {
            page: pageNumber,
          })}
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>,
    document.body,
  );
}
