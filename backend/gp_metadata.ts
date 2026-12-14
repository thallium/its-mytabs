// GP3–5 store title, subtitle and artist after a fixed 31-byte version header.
// Each field has a little-endian size including the one-byte string length.
export function recoverGpMetadata(tab: { title: string; artist: string }, header: Uint8Array) {
    const utf8 = new TextDecoder();
    if (!/^FICHIER GUITAR PRO v[345]\./.test(utf8.decode(header.subarray(1, 31)))) {
        return;
    }

    const view = new DataView(header.buffer, header.byteOffset, header.byteLength);
    let offset = 31;
    for (const key of ["title", null, "artist"] as const) {
        if (offset + 5 > header.length) {
            return;
        }
        const size = view.getUint32(offset, true);
        offset += 4;
        if (size < 1 || offset + size > header.length) {
            return;
        }
        const bytes = header.subarray(offset + 1, offset + size);
        offset += size;
        if (key && tab[key].includes("\uFFFD") && tab[key] === utf8.decode(bytes).trim()) {
            tab[key] = new TextDecoder("windows-1252").decode(bytes).trim();
        }
    }
}
