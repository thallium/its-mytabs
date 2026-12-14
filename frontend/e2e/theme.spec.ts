import { expect, test } from "./fixtures.ts";
import { TAB_ID, waitForDemoTab } from "./helpers.ts";

test("the library, upload and edit screens follow the player theme at desktop and mobile widths", async ({ page, request }) => {
    await waitForDemoTab(request);
    await page.goto("/settings");
    for (const theme of ["dark", "light"]) {
        await page.locator("#scoreColor").selectOption(theme);
        await expect(page.locator(".workspace")).toHaveAttribute("data-bs-theme", theme);
        for (const path of ["/", "/new-tab", `/tab/${TAB_ID}/edit/info`, `/tab/${TAB_ID}/edit/audio`, `/tab/${TAB_ID}/edit/tab-file`, "/settings"]) {
            await page.goto(path);
            await expect(page.locator(".workspace")).toHaveAttribute("data-bs-theme", theme);
            const panel = page.locator(path === "/" ? ".home-col-tablist" : ".my-container");
            await expect(panel).toBeVisible();
            await expect(panel).toHaveCSS("background-color", theme === "light" ? "rgb(255, 255, 255)" : "rgb(33, 37, 41)");
            for (const width of [1280, 320]) {
                await page.setViewportSize({ width, height: 800 });
                expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
            }
        }
    }
});
