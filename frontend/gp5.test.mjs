import assert from "node:assert/strict";
import test from "node:test";
import { Environment, io } from "@coderline/alphatab";
import "./src/gp5.ts";

test("GP5 leaves empty triplets for the full beat parser and skips ordinary placeholders", () => {
    const reader = Environment.buildImporters().find((candidate) => "_skipEmptyVoice" in candidate);
    reader._versionNumber = 510;
    reader.data = io.ByteBuffer.fromBuffer(Uint8Array.of(
        0x40,
        0,
        0,
        0,
        0,
        0,
        0x60,
        0,
        0,
        3,
        0,
        0,
        0,
        0,
        0,
        0,
    ));
    assert.equal(reader._skipEmptyVoice(), true);
    assert.equal(reader.data.position, 6);
    assert.equal(reader._skipEmptyVoice(), false);
    assert.equal(reader.data.position, 6);
});
