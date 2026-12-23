import path from "path";
import { readFile } from "fs/promises";
import { PDFDocument } from "@cantoo/pdf-lib";
import type { Page } from "@playwright/test";
import { test, expect } from "@editor/tests/helpers/stub-test-base";

const FIXTURES_DIR = path.join(import.meta.dirname, "../test-fixtures");

async function rightClickPage(page: Page, fixture: string, pageIndex: number) {
  await page
    .locator('input[type="file"]')
    .first()
    .setInputFiles(path.join(FIXTURES_DIR, fixture));
  await expect(
    page.locator('[data-page-index="0"] .pdf-selection-layer'),
  ).toBeAttached({ timeout: 30_000 });
  const target = page.locator(`[data-page-index="${pageIndex}"]`);
  await target.scrollIntoViewIfNeeded();
  await target.click({ button: "right" });
}

/** Page count of the PDF the print plugin loads into its hidden iframe. */
async function printedPageCount(page: Page): Promise<number> {
  const frame = page.locator('iframe[title="Print Document"]');
  await expect(frame).toHaveAttribute("src", /^blob:/);
  const bytes = await frame.evaluate(async (el) => {
    const response = await fetch((el as HTMLIFrameElement).src);
    return Array.from(new Uint8Array(await response.arrayBuffer()));
  });
  return (await PDFDocument.load(new Uint8Array(bytes))).getPageCount();
}

test("prints only the right-clicked page", async ({ page }) => {
  await rightClickPage(page, "multi-page-sample.pdf", 1);
  await page.getByRole("menuitem", { name: "Print page 2" }).click();
  expect(await printedPageCount(page)).toBe(1);
});

test("prints the whole document", async ({ page }) => {
  const source = await PDFDocument.load(
    await readFile(path.join(FIXTURES_DIR, "multi-page-sample.pdf")),
  );
  await rightClickPage(page, "multi-page-sample.pdf", 1);
  await page.getByRole("menuitem", { name: "Print whole document" }).click();
  expect(await printedPageCount(page)).toBe(source.getPageCount());
});

test("downloads only the right-clicked page", async ({ page }) => {
  await rightClickPage(page, "multi-page-sample.pdf", 1);
  const downloading = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: "Download page 2" }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe("multi-page-sample (page 2).pdf");
  const pdf = await PDFDocument.load(await readFile(await download.path()));
  expect(pdf.getPageCount()).toBe(1);
});

test("closes when the page is scrolled", async ({ page }) => {
  await rightClickPage(page, "multi-page-sample.pdf", 0);
  const item = page.getByRole("menuitem", { name: "Print page 1" });
  await expect(item).toBeVisible();
  await page.mouse.wheel(0, 200);
  await expect(item).toBeHidden();
});

test("opens at the cursor", async ({ page }) => {
  await rightClickPage(page, "multi-page-sample.pdf", 0);
  await page.keyboard.press("Escape");
  const box = await page.locator('[data-page-index="0"]').boundingBox();
  if (!box) throw new Error("Page has no bounding box");
  const x = box.x + 100;
  const y = box.y + 200;
  await page.mouse.click(x, y, { button: "right" });
  const menu = page.locator("[data-page-context-menu]");
  await expect
    .poll(async () => {
      const menuBox = await menu.boundingBox();
      return menuBox && Math.hypot(menuBox.x - x, menuBox.y - y);
    })
    .toBeLessThan(15);
});

test("leaves right-click to the text editor while it is open", async ({
  page,
}) => {
  await rightClickPage(page, "multi-page-sample.pdf", 0);
  const menu = page.locator("[data-page-context-menu]");
  await expect(menu).toBeVisible();
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Edit Text", exact: true }).click();
  const editorPage = page.getByTestId("pdf-editor-page-0");
  await expect(editorPage).toBeVisible({ timeout: 30_000 });
  await editorPage.click({ button: "right" });
  await expect(page.getByRole("menu")).toHaveCount(1);
  await expect(menu).toBeHidden();
});
