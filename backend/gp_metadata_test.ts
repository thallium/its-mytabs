import { assertEquals } from "jsr:@std/assert@^1.0.17";
import { recoverGpMetadata } from "./gp_metadata.ts";

Deno.test("recover legacy GP5 accents without overwriting edited metadata", () => {
    const header = new Uint8Array(128);
    header.set(new TextEncoder().encode("\x18FICHIER GUITAR PRO v5.00"));
    let offset = 31;
    for (const field of ["Café", "", "Wintersun / Jari Mäenpää"]) {
        header.set([field.length + 1, 0, 0, 0, field.length, ...Array.from(field, (c) => c.charCodeAt(0))], offset);
        offset += field.length + 5;
    }
    const tab = { title: "Caf�", artist: "Wintersun / Jari M�enp��" };
    recoverGpMetadata(tab, header);
    assertEquals(tab, { title: "Café", artist: "Wintersun / Jari Mäenpää" });

    const edited = { title: "Edited", artist: "Jari M�enp��" };
    recoverGpMetadata(edited, header);
    assertEquals(edited, { title: "Edited", artist: "Jari M�enp��" });
});
