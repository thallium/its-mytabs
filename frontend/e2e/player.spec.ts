import { expect, test } from "./fixtures.ts";
import { findBackingTrackTabId, openTab, waitForDemoTab } from "./helpers.ts";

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
    const drawer = await page.locator(".track-list").boundingBox();
    expect(drawer!.y).toBe((await page.locator(".viewport").boundingBox())!.y);
    await expect(page.locator(".track-list .track").first().locator(".expand")).toBeInViewport();
    await page.getByTitle("Close tracks").click();
    await expect(page.locator(".track-list")).toBeHidden();
});

test("player navigation fits in one toolbar on desktop and mobile", async ({ page, request }) => {
    await waitForDemoTab(request);
    await openTab(page, "synth");
    const tools = page.locator(".tools");
    await expect(page.locator(".my-navbar")).toHaveCount(0);
    await expect(tools.getByRole("link", { name: "Tabs", exact: true })).toHaveAttribute("href", "/");
    await expect(tools.getByRole("link", { name: "New Tab" })).toHaveAttribute("href", "/new-tab");
    await expect(tools.locator(".library")).toHaveText("");
    await expect.poll(() => tools.locator(".library img").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    for (const width of [1280, 390, 320]) {
        await page.setViewportSize({ width, height: 800 });
        const add = (await tools.locator(".new-tab").boundingBox())!;
        expect(add.x).toBeGreaterThan((await tools.getByTitle("Settings").boundingBox())!.x);
        expect(add.x).toBeLessThan((await tools.getByTitle("Share").boundingBox())!.x);
        await expect(tools.locator(".export")).toBeInViewport({ ratio: 1 });
        await expect(tools.locator(".library")).toBeInViewport({ ratio: 1 });
        expect((await page.locator(".viewport").boundingBox())!.y).toBeLessThan(80);
    }
    await tools.getByTitle("Settings").click();
    await expect(tools.getByText("All settings")).toHaveAttribute("href", "/settings");
    await tools.getByTitle("Tabs", { exact: true }).click();
    await expect(page.locator(".my-navbar")).toBeVisible();
});

test("cursor survives navigation and reload, and Stop resets it", async ({ page, request }) => {
    await waitForDemoTab(request);
    await openTab(page, "synth");
    await page.getByLabel("Seek").fill("60000");
    const position = () => page.evaluate(() => window.api.timePosition);
    await expect.poll(position).toBeGreaterThan(59900);
    await page.getByRole("link", { name: "Tabs", exact: true }).click();
    await expect(page.locator(".my-navbar")).toBeVisible();
    await openTab(page, "synth", await findBackingTrackTabId(request));
    await expect.poll(position).toBeLessThan(100);
    await openTab(page, "synth");
    await expect.poll(position).toBeGreaterThan(59900);
    await expect(page.locator(".at-cursor-beat")).toBeInViewport();
    await page.getByTitle("Stop").click();
    await expect.poll(position).toBeLessThan(100);
    await openTab(page, "synth");
    await expect.poll(position).toBeLessThan(100);
});
