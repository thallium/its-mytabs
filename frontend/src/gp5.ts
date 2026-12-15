import { Environment } from "@coderline/alphatab";

// alphaTab 1.9.0 skips a fixed six bytes for an empty GP5 second voice.
// Tuplets, chords, text, effects and mix changes carry extra data. Let
// readBeat consume those records normally. Remove once upstream fixes
// _skipEmptyVoice. ScoreLoader creates fresh instances for each import.
const importer = Environment.buildImporters().find((reader) => "_skipEmptyVoice" in reader);
if (importer) {
    const prototype = Object.getPrototypeOf(importer);
    const skipEmptyVoice = prototype._skipEmptyVoice;
    prototype._skipEmptyVoice = function () {
        const start = this.data.position;
        const flags = this.data.readByte();
        this.data.position = start;
        if (flags & 0x3e) return false;
        return skipEmptyVoice.call(this);
    };
}
