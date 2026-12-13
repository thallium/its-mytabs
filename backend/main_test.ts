import { assertEquals, assertExists } from "jsr:@std/assert@^1.0.17";
import * as fs from "@std/fs";
import * as path from "@std/path";

async function setupTest() {
    // Set up temporary directory for tests
    const tempDir = await Deno.makeTempDir();
    Deno.env.set("DATA_DIR", tempDir);
    Deno.env.set("MYTABS_HOST", "127.0.0.1");
    Deno.env.set("MYTABS_PORT", "47778");
    return tempDir;
}

const tempDir = await setupTest();

// Ensure minimal frontend dist/index.html exists so main() won't exit
const distDir = path.join("./", "dist");
await fs.ensureDir(distDir);
const indexPath = path.join(distDir, "index.html");
const createdIndex = !await fs.exists(indexPath);
if (createdIndex) {
    await Deno.writeTextFile(indexPath, "<html><head></head><body>test</body></html>");
}

// Now import functions after env setup
const { createTab, addAudio, getTab } = await import("./tab.ts");
const { main, closeServer } = await import("./main.ts");

// Simulate an existing installation with settings saved by the original owner.
const { kv, migrate } = await import("./db.ts");
await kv.set(["user_setting", "previous-owner"], { scale: 1.25 });

// Start the server
await main();
// Wait a moment for server to be ready
await new Promise((res) => setTimeout(res, 5000));

const baseURL = `http://127.0.0.1:47778`;

Deno.test({
    name: "local upload, edit, download, audio and delete work without a session",
    sanitizeOps: false,
    sanitizeResources: false,
    fn: async () => {
        const data = new Uint8Array([1, 2, 3]);
        const form = new FormData();
        form.append("file", new File([data], "sample.gp"));
        const upload = await fetch(baseURL + "/api/new-tab", { method: "POST", body: form });
        const { id } = await upload.json();
        assertExists(id);
        const url = baseURL + "/api/tab/" + id;
        const edit = await fetch(url, { method: "POST", body: JSON.stringify({ title: "Edited", artist: "Artist" }) });
        assertEquals((await edit.json()).ok, true);
        assertEquals((await (await fetch(url)).json()).tab.title, "Edited");
        assertEquals(await (await fetch(url + "/file")).bytes(), data);
        await addAudio(await getTab(id), data, "sample.mp3");
        assertEquals(await (await fetch(url + "/audio/sample.mp3")).bytes(), data);
        assertEquals((await (await fetch(url, { method: "DELETE" })).json()).ok, true);
    },
});

Deno.test("shared server settings and retired account routes", async () => {
    const url = baseURL + "/api/settings";
    assertEquals((await (await fetch(url)).json()).setting, { scale: 1.25 });
    const setting = { scale: 1.5 };
    const save = await fetch(url, { method: "POST", body: JSON.stringify(setting) });
    assertEquals((await save.json()).ok, true);
    await migrate();
    assertEquals((await (await fetch(url)).json()).setting, setting);
    for (const route of ["/api/is-finish-setup", "/api/auth/get-session", "/api/tab/1/temp-token"]) {
        const res = await fetch(baseURL + route);
        await res.text();
        assertEquals(res.status, 404);
    }
});

Deno.test({
    name: "opening a tab records last access and it appears in the tab list (HTTP)",
    sanitizeOps: false,
    sanitizeResources: false,
    fn: async () => {
        const tabData = new Uint8Array([230, 231, 232]);
        const id = await createTab(tabData, "gp", "Recent Test", "Recent Artist", "recent.gp");

        // No last access yet (kv.list leaves missing keys undefined)
        let tabs = await (await fetch(`${baseURL}/api/tabs`)).json();
        let tab = tabs.tabs.find((t: { id: string }) => t.id === id);
        assertExists(tab);
        assertEquals(tab.lastAccessAt, undefined);

        // Open the tab
        const res1 = await fetch(`${baseURL}/api/tab/${encodeURIComponent(id)}`, { method: "GET" });
        assertEquals(res1.status, 200);

        // lastAccessAt is now present on the tab in the list
        tabs = await (await fetch(`${baseURL}/api/tabs`)).json();
        tab = tabs.tabs.find((t: { id: string }) => t.id === id);
        assertExists(tab);
        assertExists(tab.lastAccessAt);
        assertEquals(typeof tab.lastAccessAt, "string");
        assertEquals(Number.isNaN(new Date(tab.lastAccessAt).getTime()), false, "lastAccessAt is a valid date");
    },
});

Deno.test({
    name: "tab list with more than 10 tabs still returns last access times (HTTP)",
    sanitizeOps: false,
    sanitizeResources: false,
    fn: async () => {
        // Create 12 tabs (one more than the kv.getMany 10-key limit)
        const ids: string[] = [];
        for (let i = 0; i < 12; i++) {
            const tabData = new Uint8Array([200 + i, 100, 50]);
            const id = await createTab(tabData, "gp", `Bulk ${i}`, "Bulk Artist", `bulk-${i}.gp`);
            ids.push(id);
        }

        // Open a handful of them so they get last access times
        for (const id of ids.slice(0, 5)) {
            const res = await fetch(`${baseURL}/api/tab/${encodeURIComponent(id)}`, { method: "GET" });
            assertEquals(res.status, 200);
        }

        // The list endpoint must not 400 even with >10 tabs; the opened tabs
        // carry a lastAccessAt.
        const tabs = await (await fetch(`${baseURL}/api/tabs`)).json();
        assertEquals(Array.isArray(tabs.tabs), true);
        assertEquals(tabs.tabs.length >= 12, true, `expected >= 12 tabs, got ${tabs.tabs.length}`);

        const opened = tabs.tabs.filter((t: { lastAccessAt: unknown }) => t.lastAccessAt);
        assertEquals(opened.length >= 5, true, `expected >= 5 tabs with lastAccessAt, got ${opened.length}`);
    },
});

Deno.test.afterAll(async () => {
    closeServer();

    try {
        if (createdIndex) {
            await Deno.remove(indexPath);
        }
        await Deno.remove(distDir);
    } catch {
        // ignore
    }

    await fs.emptyDir(tempDir);
    await Deno.remove(tempDir);
});
