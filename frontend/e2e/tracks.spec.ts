import { expect, test } from "./fixtures.ts";
import { openTab, selectBars, waitForDemoTab } from "./helpers.ts";

test.describe("track controls", () => {
    test("track list opens, lists the tracks and closes", async ({ page, request }) => {
        await waitForDemoTab(request);
        await openTab(page, "synth");

        await expect(page.locator(".track-list")).toBeVisible();
        await expect(page.locator(".track-list .track")).toHaveCount(4);

        const names = await page.locator(".track-list .track .name").allTextContents();
        expect(names.length).toBe(4);
        expect(names.every((n) => n.trim().length > 0)).toBe(true);

        // The pinned sidebar stays open until dismissed
        await page.getByTitle("Close tracks").click();
        await expect(page.locator(".track-list")).toBeHidden();
    });

    test("switching track updates the selected track", async ({ page, request }) => {
        await waitForDemoTab(request);
        await openTab(page, "synth");

        await page.locator(".track-list .track .name").nth(1).click();
        await expect(page.locator(".track-list .track").nth(0)).not.toHaveClass(/active/);
        await expect(page.locator(".track-list .track").nth(1)).toHaveClass(/active/);
    });

    test("multiple solos toggle independently and preserve manual mutes", async ({ page, request }) => {
        await waitForDemoTab(request);
        await openTab(page, "synth");

        const solos = page.locator(".track-list .solo");
        const mutes = page.locator(".track-list .mute");
        await mutes.nth(2).click();
        await solos.nth(0).click();
        await solos.nth(1).click();
        await expect(page.locator(".solo.active")).toHaveCount(2);
        await expect(solos.nth(0)).toHaveAttribute("aria-pressed", "true");
        await expect(solos.nth(1)).toHaveAttribute("aria-pressed", "true");

        await solos.nth(0).click();
        await expect(solos.nth(0)).toHaveAttribute("aria-pressed", "false");
        await expect(solos.nth(1)).toHaveAttribute("aria-pressed", "true");
        await solos.nth(1).click();
        await expect(page.locator(".solo.active")).toHaveCount(0);
        await expect(page.locator(".mute.active")).toHaveCount(1);
        await expect(mutes.nth(2)).toHaveAttribute("aria-pressed", "true");
    });

    test("mute toggles the track and can be undone", async ({ page, request }) => {
        await waitForDemoTab(request);
        await openTab(page, "synth");

        const muteButtons = page.locator(".track-list .track .mute");

        await muteButtons.nth(0).click();
        await expect(muteButtons.nth(0)).toHaveClass(/active/);

        await muteButtons.nth(0).click();
        await expect(muteButtons.nth(0)).not.toHaveClass(/active/);
    });

    test("track volume slider updates immediately", async ({ page, request }) => {
        await waitForDemoTab(request);
        await openTab(page, "synth");

        await page.locator(".track .expand").first().click();
        const volumeInput = page.locator(".track-list .track .track-volume input").nth(0);

        await expect(volumeInput).toHaveAttribute("type", "range");
        await expect(volumeInput).toHaveValue("100");
        await volumeInput.fill("60");
        await expect(page.locator(".track-list .track-volume").first()).toHaveText("60%");
        await expect(volumeInput).toHaveValue("60");

        await volumeInput.press("End");
        await volumeInput.press("ArrowRight");
        await expect(volumeInput).toHaveValue("100");
    });

    test("switching track clears the highlighted range", async ({ page, request }) => {
        await waitForDemoTab(request);
        await openTab(page, "synth");

        await selectBars(page, 1, 3);
        await expect(page.getByRole("button", { name: "Restart" })).toBeVisible();
        await expect(page.locator(".at-selection-handle-start")).toBeVisible();

        await page.locator(".track-list .track .name").nth(1).click();

        await expect.poll(() => page.evaluate(() => window.api.playbackRange)).toBeNull();
        await expect(page.getByRole("button", { name: "Restart" })).toBeHidden();
        await expect(page.locator(".at-selection-handle-start")).toBeHidden();
        await expect(page.locator(".at-selection-close")).toBeHidden();
    });

    test("switching to the drums track re-renders the score", async ({ page, request }) => {
        await waitForDemoTab(request);
        await openTab(page, "synth");

        const drumsIndex = await page.evaluate(
            () => window.api.score.tracks.findIndex((t) => t.staves[0].isPercussion),
        );
        expect(drumsIndex).toBeGreaterThan(-1);
        const drums = page.locator(".track-list .track").nth(drumsIndex);
        await drums.locator(".name").click();
        await page.waitForFunction((id) => {
            const api = window.api;
            return !!api.boundsLookup?.findBeat(api.score.tracks[id].staves[0].bars[0].voices[0].beats[0]);
        }, drumsIndex);
        await drums.locator(".expand").click();
        await expect(drums.getByRole("button", { name: "Tab", exact: true })).toBeDisabled();
        await expect(drums.getByRole("button", { name: "Score", exact: true })).toHaveAttribute("aria-pressed", "true");
    });

    test("notation toggles combine independently for each track", async ({ page, request }) => {
        await waitForDemoTab(request);
        await openTab(page, "synth");
        const tracks = page.locator(".track-list .track");
        await tracks.first().locator(".expand").click();
        const notation = page.getByRole("group", { name: "Notation" });
        const option = (name: string) => notation.getByRole("button", { name, exact: true });
        await option("Score").click();
        await expect(option("Tab")).toBeDisabled();
        await expect(page.locator(".viewport svg text").first()).toBeVisible();
        await option("Slash").click();
        await option("Numbered").click();
        await option("Tab").click();
        await expect.poll(() => page.evaluate(() => window.api.score.tracks.slice(0, 2).map(({ staves: [s] }) => [s.showStandardNotation, s.showTablature, s.showSlash, s.showNumbered]))).toEqual([[
            false,
            false,
            true,
            true,
        ], [true, true, false, false]]);
        await tracks.nth(1).locator(".name").click();
        await tracks.first().locator(".name").click();
        await expect(option("Slash")).toHaveAttribute("aria-pressed", "true");
        await expect(option("Numbered")).toHaveAttribute("aria-pressed", "true");
        await expect(page.locator(".viewport svg text").first()).toBeVisible();
    });
});
