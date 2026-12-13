import { expect, test } from "./fixtures.ts";
import { openTab, waitForDemoTab } from "./helpers.ts";

test("section labels use the beat text row above palm mutes", async ({ page, request }) => {
    await waitForDemoTab(request);
    await openTab(page, "synth");
    const labels = await page.evaluate(async () => {
        const api = window.api;
        const score = api.score;
        score.masterBars[0].section = { marker: "", text: "0:00 Intro" };
        for (const track of score.tracks) {
            const beats = track.staves[0].bars[0].voices[0].beats;
            beats[0].text = "Slowly";
            for (const beat of beats) {
                for (const note of beat.notes) {
                    note.isPalmMute = true;
                }
            }
        }
        const rendered = new Promise<void>((resolve) => api.renderFinished.on(() => resolve()));
        // The runtime emitter exposes trigger, but its public type only lists subscriptions.
        const loaded = api.scoreLoaded as typeof api.scoreLoaded & { trigger(value: typeof score): void };
        loaded.trigger(score);
        await rendered;
        return score.tracks.map((track) => track.staves[0].bars[0].voices[0].beats[0].text);
    });
    expect(labels).toEqual(Array(labels.length).fill("0:00 Intro\nSlowly"));
});
