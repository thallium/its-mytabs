import { expect, test } from "./fixtures.ts";
import { openTab, waitForDemoTab } from "./helpers.ts";

test("player supports multi-track visibility, seeking and master volume", async ({ page, request }) => {
    await waitForDemoTab(request);
    await openTab(page, "synth");
    await page.getByText("Show all", { exact: true }).click();
    await expect.poll(() => page.evaluate(() => window.api.tracks.length)).toBe(4);
    await page.waitForFunction(() => {
        const api = window.api;
        return !!api.boundsLookup?.findBeat(api.score.tracks[3].staves[0].bars[0].voices[0].beats[0]);
    });
    await expect.poll(() => page.evaluate(() => window.api.boundsLookup?.isFinished)).toBe(true);
    await expect(page.locator(".viewport svg text").first()).toBeVisible();
    await page.getByText("Show first", { exact: true }).click();
    await expect.poll(() => page.evaluate(() => window.api.tracks.length)).toBe(1);
    await page.getByLabel("Master volume").fill("45");
    await expect.poll(() => page.evaluate(() => window.api.masterVolume)).toBeCloseTo(0.45);
    await page.getByLabel("Seek").fill("5000");
    await expect.poll(() => page.evaluate(() => window.api.timePosition)).toBeGreaterThan(4000);
    await page.getByTitle("Stop").click();
    await expect.poll(() => page.evaluate(() => window.api.timePosition)).toBeLessThan(1000);
    await page.getByRole("button", { name: "Settings" }).click();
    await page.getByLabel("Notation").selectOption("tab");
    await expect.poll(() => page.evaluate(() => window.api.score.tracks[0].staves[0].showStandardNotation)).toBe(false);
    const download = page.waitForEvent("download");
    await page.getByTitle("Export original file").click();
    expect((await download).suggestedFilename()).toMatch(/\.gp\w*$/i);
});

test("mobile tracks drawer can be opened and closed", async ({ page, request }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await waitForDemoTab(request);
    await openTab(page, "synth");
    await expect(page.locator(".viewport svg text").first()).toBeVisible();
    await expect(page.getByLabel("Master volume")).toBeInViewport();
    await page.getByTitle("Tracks", { exact: true }).click();
    await expect(page.locator(".track-list")).toBeVisible();
    await page.getByTitle("Close tracks").click();
    await expect(page.locator(".track-list")).toBeHidden();
});
