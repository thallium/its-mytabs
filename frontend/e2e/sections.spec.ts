import { expect, test } from "./fixtures.ts";
import { openTab, waitForDemoTab } from "./helpers.ts";

for (const scoreStyle of ["tab", "score-tab"]) {
    test(`section labels clear palm mutes in ${scoreStyle}`, async ({ page, request }) => {
        await waitForDemoTab(request);
        await page.addInitScript((scoreStyle) => localStorage.setItem("userSetting", JSON.stringify({ scoreStyle })), scoreStyle);
        await openTab(page, "synth");
        await page.evaluate(() => {
            const api = window.api;
            const score = api.score;
            score.masterBars[0].section = { marker: "", text: "0:00 Intro" };
            for (const beat of score.tracks[0].staves[0].bars[0].voices[0].beats) {
                for (const note of beat.notes) note.isPalmMute = true;
            }
            api.renderScore(score, [0]);
        });
        const section = page.getByText("0:00 Intro", { exact: true }).first();
        const mute = page.getByText("P.M.", { exact: true }).first();
        await expect(section).toBeVisible();
        await expect(mute).toBeVisible();
        const label = (await section.boundingBox())!;
        expect(label.y + label.height).toBeLessThanOrEqual((await mute.boundingBox())!.y);
    });
}
