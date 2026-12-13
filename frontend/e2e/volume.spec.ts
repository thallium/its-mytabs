import { expect, test } from "./fixtures.ts";
import { AUDIO_FILENAME, openTab, waitForAudioReady, waitForDemoTab } from "./helpers.ts";

test("mixer controls audible synth output", async ({ page, request }) => {
    await waitForDemoTab(request);
    await page.addInitScript(() => {
        // Tap the synth's output without altering the path to the speakers.
        AudioNode.prototype.connect = new Proxy(AudioNode.prototype.connect, {
            apply(connect, node, args) {
                if (args[0] instanceof AudioDestinationNode && (node instanceof AudioWorkletNode || node instanceof ScriptProcessorNode)) {
                    const meter = node.context.createAnalyser();
                    Reflect.apply(connect, node, [meter]);
                    const samples = new Float32Array(meter.fftSize);
                    Object.assign(window, {
                        synthPeak() {
                            meter.getFloatTimeDomainData(samples);
                            return Math.max(...samples.map(Math.abs));
                        },
                    });
                }
                return Reflect.apply(connect, node, args);
            },
        });
    });
    await openTab(page, "synth");

    const peak = () => page.evaluate(() => (window as Window & { synthPeak(): number }).synthPeak?.() ?? 0);
    const row = page.locator(".track-list .track").first();
    await row.locator(".expand").click();
    await row.locator(".solo").click();
    const slider = row.locator("input");
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await expect.poll(peak).toBeGreaterThan(.0001);
    await slider.fill("0");
    await expect.poll(peak).toBe(0);
    // With the first solo silent, adding a second must restore sound.
    const secondSolo = page.locator(".track-list .solo").nth(1);
    await secondSolo.click();
    await expect.poll(peak).toBeGreaterThan(.0001);
    await secondSolo.click();
    await expect.poll(peak).toBe(0);
    await slider.fill("100");
    await expect.poll(peak).toBeGreaterThan(.0001);
    await page.getByLabel("Master volume").fill("0");
    await expect.poll(peak).toBeLessThan(.00001);
    await page.getByLabel("Master volume").fill("100");
    await expect.poll(peak).toBeGreaterThan(.0001);
});

test("master volume follows the source and synth mix survives a round trip", async ({ page, request }) => {
    await waitForDemoTab(request);
    await openTab(page, "synth");
    const row = page.locator(".track-list .track").first();
    await row.locator(".expand").click();
    const slider = row.locator("input");
    const master = page.getByLabel("Master volume");
    await slider.fill("23");
    await master.fill("42");
    await page.click(".audio-selector .button");
    await page.locator(".audio-list .audio.item", { hasText: AUDIO_FILENAME }).click();
    await waitForAudioReady(page);
    const volume = () => page.locator("audio").evaluate((a: HTMLAudioElement) => a.volume);
    await expect(slider).toBeDisabled();
    await expect.poll(volume).toBeCloseTo(.42);
    await master.fill("12");
    await expect.poll(volume).toBeCloseTo(.12);
    await page.evaluate(() => {
        const player = window.api.player;
        const send = player.setChannelVolume.bind(player);
        const levels: Record<number, number> = {};
        Object.assign(window, { levels });
        player.setChannelVolume = (channel, value) => {
            levels[channel] = value;
            send(channel, value);
        };
    });
    await page.getByRole("button", { name: "Switch to Synth" }).click();
    await expect(slider).toBeEnabled();
    await expect(slider).toHaveValue("23");
    await expect.poll(() =>
        page.evaluate(() => {
            const { primaryChannel, secondaryChannel } = window.api.score.tracks[0].playbackInfo;
            const { levels } = window as Window & { levels: Record<number, number> };
            return [levels[primaryChannel], levels[secondaryChannel]];
        })
    ).toEqual([.23, .23]);
});
