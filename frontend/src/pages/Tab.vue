<script>
import {
    ActionBuffer,
    baseURL,
    checkFetch,
    connectSocketIO,
    convertAlphaTexSyncPoint,
    findPreferredTrack,
    generalError,
    getInstrumentName,
    getSetting,
    isFirefox,
    releaseWakeLock,
    requestWakeLock,
} from "../app.js";
import { AudioLines, ChevronDown, Code, Download, Eye, EyeOff, Link2, ListMusic, Pause, Play, Plus, Repeat, RotateCcw, SlidersHorizontal, Square, Timer, Triangle, Volume2, X } from "@lucide/vue";
import { defineComponent } from "vue";
import { notify } from "@kyvg/vue3-notification";
import { getKeySignature } from "../util.ts";
import { countIn } from "../count-in.ts";
import { setupSelection } from "../selection.ts";

const alphaTab = await import("@coderline/alphatab");
const { ScrollMode } = alphaTab;
const notationOptions = {
    showStandardNotation: "Score",
    showTablature: "Tab",
    showSlash: "Slash",
    showNumbered: "Numbered",
};

function canTab(staff) {
    return !staff.isPercussion && staff.stringTuning.tunings.length > 0;
}

function trackNotation(track) {
    return Object.keys(notationOptions).filter((key) => track.staves.some((staff) => staff[key] && (key !== "showTablature" || canTab(staff))));
}

const speedActionBuffer = new ActionBuffer(1000);
const syncOffsetYoutubeActionBuffer = new ActionBuffer(200);
const syncOffsetAudioActionBuffer = new ActionBuffer(200);

export default defineComponent({
    /**
     * @type {SocketIOClient.Socket}
     */
    socket: null,

    /**
     * @type {alphaTab.AlphaTabApi}
     */
    api: null,

    audioHandler: null,

    alphaTabYoutubeHandler: null,

    youtubePlayer: null,

    components: { AudioLines, ChevronDown, Code, Download, Eye, EyeOff, Link2, ListMusic, Pause, Play, Plus, Repeat, RotateCcw, SlidersHorizontal, Square, Timer, Triangle, Volume2, X },
    data() {
        return {
            demo: window.isDemo,
            title: "",
            artist: "",
            youtube: {},
            tabID: -1,
            cursorInitialized: false,
            tracks: [],
            showTrackList: window.innerWidth >= 800,
            visibleTracks: [],
            master: 100,
            elapsed: 0,
            duration: 0,
            tempo: 0,
            meter: "",
            barCount: 0,
            exportBase: baseURL,
            showAudioList: false,
            showSettings: false,
            expandedTrack: null,
            notationOptions,
            tab: {},
            playing: false,
            enableCountIn: false,
            enableMetronome: false,
            isCountingIn: false,
            seekDownBeat: null,
            enableBackingTrack: true,
            isLooping: false,
            speed: 100,
            ready: false,
            selectedTrack: 0,
            currentAudio: "synth",
            youtubeList: [],
            audioList: [],
            audio: {},
            scrollMode: ScrollMode.Continuous,
            keySignature: "",
            playbackRange: null,
            savedPlaybackRange: null,
            playbackRangeRestoreTimer: undefined,
            selectionController: null,
            keepAwakeContext: null,

            keyEvents: (e) => {
                if (e.target instanceof HTMLInputElement) return;
                if (e.code === "Space") {
                    e.preventDefault();
                    this.playPause();
                } else if (e.code === "ArrowLeft") {
                    e.preventDefault();
                    this.moveToBar(-1);
                } else if (e.code === "ArrowRight") {
                    e.preventDefault();
                    this.moveToBar(1);
                } else if (e.code === "ArrowUp") {
                    e.preventDefault();
                    const result = this.playFromHighlightedRange();

                    // Also act as the key S if not highlighted
                    if (!result) {
                        this.playFromFirstBarContainingNotes(-2);
                    }
                } else if (e.code === "KeyS") {
                    e.preventDefault();
                    this.playFromFirstBarContainingNotes(-2);
                }
            },
            setting: {},
            simpleSyncSecond: -1,
            toolbarAutoHide: false,
            isInitializingAudio: false, // Flag to prevent sync point clearing during audio init
        };
    },
    computed: {
        animatedCursor() {
            return this.setting.cursor === "animated" || this.setting.scrollMode === ScrollMode.Smooth;
        },

        syncMethod() {
            if (this.currentAudio.startsWith("youtube-")) {
                return this.youtube.syncMethod;
            } else if (this.currentAudio.startsWith("audio-")) {
                return this.audio.syncMethod;
            } else {
                return undefined;
            }
        },
    },

    watch: {
        async simpleSyncSecond(newVal, oldVal) {
            if (!this.api) {
                return;
            }

            // Skip if we're in the middle of initializing audio to prevent clearing sync points
            if (this.isInitializingAudio) {
                console.log("Skipping simpleSyncSecond watcher during audio initialization");
                return;
            }

            let obj;

            if (this.currentAudio.startsWith("youtube-")) {
                if (!this.youtube) {
                    return;
                }
                obj = this.youtube;
            } else if (this.currentAudio.startsWith("audio-")) {
                if (!this.audio) {
                    return;
                }
                obj = this.audio;
            }

            this.pause();

            obj.simpleSync = this.simpleSyncSecond * 1000;

            // Bug? If change to EnabledExternalMedia, andthis.api.updateSettings(), this sync point can not be applied correctly.
            // So it must change to EnabledSynthesizer first, then change to EnabledExternalMedia
            this.api.settings.player.playerMode = alphaTab.PlayerMode.EnabledSynthesizer;
            this.api.updateSettings();

            this.simpleSync(obj.simpleSync);

            // Restore
            this.api.settings.player.playerMode = alphaTab.PlayerMode.EnabledExternalMedia;
            this.api.updateSettings();

            // Save
            if (this.currentAudio.startsWith("youtube-")) {
                this.attachAudioHandler(this.alphaTabYoutubeHandler);
                syncOffsetYoutubeActionBuffer.run(() => {
                    if (oldVal !== -1) {
                        this.saveYoutube();
                    }
                });
            } else {
                this.attachAudioHandler(this.audioHandler);
                syncOffsetAudioActionBuffer.run(() => {
                    if (oldVal !== -1) {
                        this.saveAudio();
                    }
                });
            }
        },

        "youtube.simpleSync"() {
            if (!this.api || !this.youtube) {
                return;
            }
            this.simpleSyncSecond = parseFloat((this.youtube.simpleSync / 1000).toFixed(2));
        },

        "audio.simpleSync"() {
            if (!this.api || !this.audio) {
                return;
            }
            this.simpleSyncSecond = parseFloat((this.audio.simpleSync / 1000).toFixed(2));
        },

        playing() {
            if (!this.api) {
                return;
            }

            if (this.playing) {
                // Keep the endpoint open for keyboard play (no pointerdown)
                this.keepAudioDeviceAwake();

                this.api.settings.player.scrollMode = this.scrollMode;
                this.api.updateSettings();

                // alphaTab only supports count-in natively for the synthesizer player.
                // For external audio sources, play a custom Web Audio count-in first.
                if (this.enableCountIn && this.needsCustomCountIn()) {
                    this.startExternalCountIn();
                } else {
                    this.api.play();
                }

                requestWakeLock();
            } else {
                countIn.cancel();
                this.isCountingIn = false;
                this.api.pause();
                releaseWakeLock();
            }

            // Hide the cursor when playing
            if (this.setting.cursor === "invisible" || this.setting.cursor === "bar") {
                const cursor = document.querySelector(".at-cursor-beat");
                if (cursor) {
                    if (this.playing) {
                        console.log("Hide cursor");
                        cursor.classList.add("invisible");
                    } else {
                        console.log("Show cursor");
                        cursor.classList.remove("invisible");
                    }
                }
            }

            // Show the bar cursor if enabled
            if (this.setting.cursor === "bar") {
                const barCursor = document.querySelector(".at-cursor-bar");
                if (barCursor) {
                    barCursor.classList.add("enable");
                }
            }
        },

        enableCountIn() {
            if (!this.api) {
                return;
            }
            this.applyCountInVolume();
            this.setConfig("enableCountIn", this.enableCountIn);
        },

        enableMetronome() {
            if (!this.api) {
                return;
            }
            if (this.enableMetronome) {
                this.api.metronomeVolume = 1;
            } else {
                this.api.metronomeVolume = 0;
            }
            this.setConfig("enableMetronome", this.enableMetronome);
        },

        isLooping() {
            if (!this.api) {
                return;
            }
            this.api.isLooping = this.isLooping;
            this.setConfig("isLooping", this.isLooping);
        },

        speed(newVal) {
            if (!this.api) {
                return;
            }
            console.log("Speed changed to:", newVal);

            let speed = newVal;

            if (typeof speed !== "number" || isNaN(speed)) {
                speed = 100;
            } else if (speed < 20) {
                speed = 20;
            } else if (speed > 1000) {
                speed = 1000;
            }

            // Rate limit the speed change action
            speedActionBuffer.run(() => {
                this.api.playbackSpeed = parseFloat((speed / 100).toFixed(2));
                this.setConfig("speed", speed);
            });
        },

        // Switch Audio Source
        async currentAudio() {
            console.log("Switching audio to:", this.currentAudio);

            if (!this.api) {
                return;
            }

            // alphaTab's native count-in only works on the synthesizer player, so reset
            // its volume here to avoid a silent count-in running on external media.
            this.applyCountInVolume();

            // Save the playback range before switching audio source.
            const range = this.api.playbackRange;
            if (range) {
                this.savedPlaybackRange = { startTick: range.startTick, endTick: range.endTick };
            }

            this.api.player.masterVolume = this.master / 100;

            if (this.currentAudio === "synth") {
                await this.initSynth();
            } else if (this.currentAudio === "backingTrack") {
                this.api.settings.player.playerMode = alphaTab.PlayerMode.EnabledBackingTrack;
                this.api.updateSettings();
                this.pause();
            } else if (this.currentAudio.startsWith("youtube-")) {
                const videoID = this.currentAudio.substring(8);
                await this.initYoutube(videoID);
            } else if (this.currentAudio.startsWith("audio-")) {
                const filename = this.currentAudio.substring(6);
                await this.initAudio(filename);
            } else if (this.currentAudio === "none") {
                // Workaround: alphaTab.PlayerMode.Disabled is not working, so just mute the volume
                this.api.player.masterVolume = 0;
                this.pause();
            } else {
                // Unknown audio source, fallback to synth
                await this.initSynth();
                notify({
                    type: "error",
                    title: "Error",
                    text: "Unknown audio source, fallback to synth.",
                });
                return;
            }

            this.setConfig("audio", this.currentAudio);
        },
    },

    // Mounted
    async mounted() {
        this.setting = getSetting();
        this.toolbarHidden = this.setting.toolbarAutoHide;
        this.tabID = this.$route.params.id;
        const urlParams = new URLSearchParams(window.location.search);

        try {
            // Override trackID if provided in URL
            const trackParam = urlParams.get("track");
            if (trackParam) {
                const id = parseInt(trackParam);
                if (!isNaN(id)) {
                    this.setConfig("trackID", id);
                }
            }

            // Override audio source if provided in URL
            const audioParam = urlParams.get("audio");
            if (audioParam) {
                this.setConfig("audio", audioParam);
            }

            const trackID = this.getConfig("trackID", -1);

            // Load the AlphaTab
            await this.load(trackID);

            window.addEventListener("pagehide", this.saveCursor);
            window.addEventListener("keydown", this.keyEvents);

            // Warm up the audio device on first interaction
            window.addEventListener("pointerdown", this.keepAudioDeviceAwake, { once: true });

            // Close open lists when clicking outside
            this._onDocumentClick = (e) => {
                try {
                    if (this.showSettings && !this.$refs.settingsPanel?.contains(e.target) && !this.$refs.settingsButton?.contains(e.target)) {
                        this.showSettings = false;
                    }
                    // Audio list
                    if (this.showAudioList) {
                        const sel = this.$refs.audioSelector;
                        const list = this.$refs.audioList;
                        if (!sel.contains(e.target) && !list.contains(e.target)) {
                            this.showAudioList = false;
                        }
                    }
                } catch (err) {
                    console.error(err);
                }
            };
            window.addEventListener("click", this._onDocumentClick);
        } catch (e) {
            notify({
                type: "error",
                title: "Error",
                text: e.message,
            });
        }

        await this.initSocketIO();

        console.log("Mounted");
    },
    beforeUnmount() {
        console.log("Before unmount");
        this.destroyContainer();
        window.removeEventListener("pagehide", this.saveCursor);
        window.removeEventListener("keydown", this.keyEvents);
        window.removeEventListener("pointerdown", this.keepAudioDeviceAwake);
        this.closeKeepAwakeContext();

        if (this._onDocumentClick) {
            window.removeEventListener("click", this._onDocumentClick);
            this._onDocumentClick = undefined;
        }

        this.socket.disconnect();
    },
    methods: {
        async load(trackID) {
            if (this.api) {
                this.destroyContainer();
            }

            const res = await fetch(baseURL + `/api/tab/${this.tabID}`);

            await checkFetch(res);
            const data = await res.json();
            if (data.tab) {
                this.tab = data.tab;
                this.youtubeList = data.youtubeList;
                this.audioList = data.audioList;
            }

            // Requested trackID may be invalid, so we need to get the actual trackID used
            trackID = await this.initContainer(trackID);

            this.setConfig("trackID", trackID);
        },

        countIn() {
            this.enableCountIn = !this.enableCountIn;
        },

        metronome() {
            this.enableMetronome = !this.enableMetronome;
        },

        loop() {
            this.isLooping = !this.isLooping;
        },

        playPause() {
            if (!this.api || !this.ready) {
                return;
            }

            this.playing = !this.playing;
        },

        play() {
            if (!this.api || !this.ready) {
                return;
            }
            this.playing = true;
        },

        pause() {
            if (!this.api || !this.ready) {
                return;
            }
            this.playing = false;
        },

        /**
         * Start (or restart) playback.
         *
         * The `playing` watcher only reacts to state changes, so restarting while
         * already playing (e.g. the "Restart" button) would never re-run the
         * count-in. When count-in is enabled, stop first and count in again.
         */
        startPlayback() {
            if (this.playing && this.enableCountIn) {
                this.api.pause();

                if (this.needsCustomCountIn()) {
                    this.startExternalCountIn();
                } else {
                    // alphaTab runs its native count-in when play() is called from a paused state
                    this.api.play();
                }
            } else {
                this.play();
            }
        },

        /**
         * Play from the beginning of highlighted range
         * Do nothing if no bar is highlighted
         */
        playFromHighlightedRange() {
            if (!this.api || !this.ready) {
                return;
            }

            const playbackRange = this.api.playbackRange;
            if (!playbackRange) {
                return false;
            }

            this.api.tickPosition = playbackRange.startTick;
            this.startPlayback();
            return true;
        },

        /**
         * A stable identifier for a beat, used to tell a plain click on a beat
         * from a drag-selection. Different model instances can represent the
         * same logical beat (e.g. multiple voices), so compare bar + beat + tick.
         * @param beat The beat from a beatMouseDown/beatMouseUp event
         * @returns {string | null}
         */
        getBeatKey(beat) {
            const modelBeat = beat ? beat.beat ?? beat : null;
            const bar = modelBeat && modelBeat.voice ? modelBeat.voice.bar : null;
            if (!bar) {
                return null;
            }
            return `${bar.index}:${modelBeat.index}:${modelBeat.absolutePlaybackStart}`;
        },

        /**
         * Keep the audio endpoint awake with a silent WebAudio graph.
         * Firefox drops the device while external audio is paused (~0.5-1s to wake).
         */
        keepAudioDeviceAwake() {
            if (!isFirefox()) {
                return;
            }

            try {
                if (!this.keepAwakeContext) {
                    // eslint-disable-next-line no-undef
                    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
                    if (!AudioContextClass) {
                        return;
                    }

                    const context = new AudioContextClass();
                    const oscillator = context.createOscillator();
                    const gain = context.createGain();
                    gain.gain.value = 0.00001;
                    oscillator.connect(gain);
                    gain.connect(context.destination);
                    oscillator.start();
                    this.keepAwakeContext = context;
                }

                this.keepAwakeContext.resume?.();
            } catch (e) {
                console.error("Failed to keep the audio device awake", e);
            }
        },

        closeKeepAwakeContext() {
            try {
                this.keepAwakeContext?.close();
            } catch {
                // Already closed
            }
            this.keepAwakeContext = null;
        },

        /**
         * Whether the current audio source needs our custom Web Audio count-in.
         * alphaTab only implements count-in natively for the synthesizer player,
         * for external media the count-in is silent and playback starts instantly.
         * @returns {boolean}
         */
        needsCustomCountIn() {
            return (
                this.currentAudio.startsWith("audio-") ||
                this.currentAudio.startsWith("youtube-") ||
                this.currentAudio === "backingTrack"
            );
        },

        /**
         * Apply the alphaTab count-in volume according to the current settings.
         * Native count-in is only enabled on the synthesizer player, so external
         * media doesn't trigger alphaTab's silent count-in.
         */
        applyCountInVolume() {
            if (!this.api) {
                return;
            }
            this.api.countInVolume = this.enableCountIn && this.currentAudio === "synth" ? 1 : 0;
        },

        /**
         * Get the tempo and time signature at the current playback position,
         * adjusted for the playback speed, to time the count-in beats.
         * @returns {{ bpm: number, beats: number }}
         */
        getCountInInfo() {
            const masterBars = this.api.score.masterBars;
            const tick = this.api.tickPosition ?? 0;

            let bar = masterBars[0];
            for (const masterBar of masterBars) {
                if (masterBar.start <= tick) {
                    bar = masterBar;
                } else {
                    break;
                }
            }

            let bpm = 120;
            if (bar.tempoAutomations && bar.tempoAutomations.length > 0 && bar.tempoAutomations[0].value) {
                bpm = bar.tempoAutomations[0].value;
            }

            const beats = bar.timeSignatureNumerator ?? 4;
            const playbackSpeed = this.api.playbackSpeed ?? 1;
            return { bpm: bpm * playbackSpeed, beats };
        },

        /**
         * Play a count-in (one bar of metronome beats) via the Web Audio API,
         * then start the actual playback. Used for external audio sources where
         * alphaTab does not support count-in.
         */
        startExternalCountIn() {
            countIn.cancel();
            this.isCountingIn = true;

            const { bpm, beats } = this.getCountInInfo();
            countIn.start({
                bpm,
                beats,
                onFinished: () => {
                    this.isCountingIn = false;
                    if (this.playing) {
                        this.api.play();
                    }
                },
            });
        },

        /**
         * Restore the playback range that was saved before switching audio source.
         */
        restorePlaybackRange() {
            if (!this.savedPlaybackRange || !this.api) {
                return;
            }
            const range = this.savedPlaybackRange;
            this.api.playbackRange = range;

            clearTimeout(this.playbackRangeRestoreTimer);
            this.playbackRangeRestoreTimer = setTimeout(() => {
                this.savedPlaybackRange = null;
                this.playbackRangeRestoreTimer = undefined;
            }, 1500);
        },

        /**
         * If a playback range is highlighted, move the cursor to its start.
         * Switching audio sources re-creates the player / external element at
         * position 0, which drags the cursor back to the first bar.
         */
        seekToHighlightedRangeStart() {
            const range = this.api?.playbackRange;
            if (range) {
                this.api.tickPosition = range.startTick;
            }
        },

        /**
         * Play from the first bar containing notes in the current track
         * If offset is provided, play from the first bar containing notes after the offset bar
         */
        playFromFirstBarContainingNotes(offset = 0) {
            if (!this.api || !this.ready) {
                return;
            }

            // Find the first bar containing notes in the current track
            const track = this.api.score.tracks[this.selectedTrack];

            let targetBar = null;

            // Check the first staff only
            for (let i = 0; i < track.staves[0].bars.length; i++) {
                const bar = track.staves[0].bars[i];

                // See if bar contains any notes by scanning voices -> beats -> notes
                let hasNotes = false;
                if (bar && bar.voices) {
                    for (const voice of bar.voices) {
                        if (!voice || !voice.beats) continue;
                        for (const beat of voice.beats) {
                            if (beat && beat.notes && beat.notes.length > 0) {
                                hasNotes = true;
                                break;
                            }
                        }
                        if (hasNotes) break;
                    }
                }

                // Apply offset
                if (hasNotes) {
                    const bars = track.staves[0].bars;
                    // clamp target index between 0 and last bar index
                    const targetIndex = Math.max(0, Math.min(i + offset, bars.length - 1));
                    targetBar = bars[targetIndex];
                    break;
                }
            }

            if (targetBar) {
                const firstBeat = targetBar.voices[0].beats[0];
                api.tickPosition = firstBeat.absoluteDisplayStart;
            }

            this.startPlayback();
        },

        /**
         * @param trackID
         * @returns {Promise<number>} The actual trackID used
         */
        initContainer(trackID) {
            return new Promise((resolve, reject) => {
                if (this.api) {
                    this.destroyContainer();
                }

                if (!(this.$refs.bassTabContainer instanceof HTMLElement)) {
                    reject(new Error("Container element not found"));
                }

                let displayResources = {
                    barNumberColor: "#6D6D6D",
                };

                if (this.setting.scoreColor === "dark") {
                    displayResources = {
                        ...displayResources,
                        staffLineColor: "#6D6D6D",
                        barSeparatorColor: "#6D6D6D",
                        mainGlyphColor: "#A4A4A4",
                        secondaryGlyphColor: "#A4A4A4",
                        scoreInfoColor: "#A3A3A3",
                        barNumberColor: "#6D6D6D",
                    };
                }

                let layoutMode = undefined;

                if (this.setting.scoreStyle === "horizontal-tab") {
                    layoutMode = alphaTab.LayoutMode.Horizontal;
                }

                this.api = new alphaTab.AlphaTabApi(this.$refs.bassTabContainer, {
                    notation: {
                        // Hide tab rhythm when the score staff is visible (Tab + Score)
                        rhythmMode: alphaTab.TabRhythmMode.Automatic,
                        elements: {
                            scoreTitle: false,
                            scoreSubTitle: false,
                            scoreArtist: false,
                            scoreAlbum: false,
                            scoreWords: false,
                            scoreMusic: false,
                            scoreWordsAndMusic: false,
                            scoreCopyright: false,
                        },
                    },
                    core: {
                        file: baseURL + `/api/tab/${this.tabID}/file`,
                        //tracks: [trackID],
                        fontDirectory: "/font/",
                        engine: "svg",
                    },
                    player: {
                        enablePlayer: true,

                        // Always enable, so we can navigate to any position
                        enableCursor: true,
                        enableAnimatedBeatCursor: this.animatedCursor,
                        enableUserInteraction: true,
                        soundFont: "/soundfont/sonivox.sf2",
                        // Avoid initial scroll jump in scroll mode, which make it unable to see the title
                        scrollMode: ScrollMode.Off,
                        scrollElement: this.$refs.viewport,
                        scrollOffsetY: -35,
                        playerMode: alphaTab.PlayerMode.EnabledSynthesizer,
                    },
                    display: {
                        // Use staff flags so each track can combine different notation types.
                        staveProfile: alphaTab.StaveProfile.Default,
                        effectBandPaddingBottom: 11,
                        resources: displayResources,
                        layoutMode,
                        scale: this.setting.scale,
                    },
                });

                // Exposing api to window for debugging
                const api = this.api;
                window.api = api;

                // Rendering and audio initialization can finish in either order.
                // Restore once so track changes and rerenders never rewind playback.
                let revealCursor = false;
                const restoreCursor = () => {
                    if (this.api !== api || this.cursorInitialized || !api.player?.isReadyForPlayback || !api.boundsLookup?.isFinished) return;
                    this.cursorInitialized = true;
                    const tick = this.getConfig("cursorTick", 0);
                    if (Number.isFinite(tick) && tick > 0 && tick < api.endTick && !this.playing) {
                        // Auto-scroll stays off until Play, so reveal the restored beat once.
                        revealCursor = true;
                        api.tickPosition = tick;
                    }
                };
                api.postRenderFinished.on(restoreCursor);

                const updateTime = (event) => {
                    this.elapsed = event.currentTime;
                    this.duration = event.endTime;
                    this.tempo = Math.round(event.modifiedTempo || this.tempo);
                };
                this.api.midiLoaded.on(updateTime);
                this.api.playerPositionChanged.on((event) => {
                    updateTime(event);
                    if (!revealCursor || event.currentTick <= 0) return;
                    revealCursor = false;
                    // alphaTab resolves the beat and places its cursor on consecutive frames.
                    requestAnimationFrame(() =>
                        requestAnimationFrame(() => {
                            if (this.api !== api) return;
                            this.$refs.viewport.querySelector(".at-cursor-beat")?.scrollIntoView({ block: "center", inline: "nearest" });
                        })
                    );
                });

                // Custom selection handles + "click keeps the selection" behavior
                this.selectionController = setupSelection(this.$refs.bassTabContainer, this.api);

                // Used for showing/hiding the "Restart" button
                this.api.playbackRangeChanged.on(() => {
                    this.playbackRange = this.api.playbackRange;
                });

                // Restore the saved playback range once the new player is ready.
                // A source switch also resets the cursor to the first bar, so
                // put it back at the highlighted range start as well. Only do
                // this right after a source switch (while the range is saved),
                // and on a later tick once the re-initialized player settles.
                this.api.playerReady.on(() => {
                    // alphaTab initializes channel levels during the ready event.
                    // Restore the mixer after its handlers have finished.
                    queueMicrotask(() => {
                        if (this.api !== api) return;
                        restoreCursor();
                        this.setMaster(this.master);
                        if (this.currentAudio === "synth") {
                            for (const item of this.tracks) {
                                this.applyTrackVolume(item);
                                const track = api.score.tracks[item.id];
                                if (item.muted) api.changeTrackMute([track], true);
                                if (item.solo) api.changeTrackSolo([track], true);
                            }
                        }
                    });
                    this.restorePlaybackRange();
                    if (this.savedPlaybackRange) {
                        setTimeout(() => this.seekToHighlightedRangeStart(), 0);
                    }
                });

                // Clicking on the score seeks. When already playing with count-in
                // enabled, restart from the clicked beat with a count-in.
                this.api.beatMouseDown.on((beat) => {
                    this.seekDownBeat = this.getBeatKey(beat);
                });
                this.api.beatMouseUp.on((beat) => {
                    const downKey = this.seekDownBeat;
                    this.seekDownBeat = null;

                    // Only a plain click (same beat down/up), not a drag-selection
                    if (!downKey || downKey !== this.getBeatKey(beat)) {
                        return;
                    }

                    // When a range is selected, only clicks inside it count
                    if (this.selectionController && !this.selectionController.isWithinSelection(beat)) {
                        return;
                    }

                    if (this.playing && this.enableCountIn) {
                        this.startPlayback();
                    }
                });

                // iOS 16.4+: Enable audio playback even when silent switch is ON
                if ("audioSession" in navigator) {
                    try {
                        navigator.audioSession.type = "playback";
                    } catch (error) {
                        console.error("Failed to set navigator.audioSession.type to 'playback':", error);
                    }
                }

                // Score Loaded
                this.api.scoreLoaded.on(async (score) => {
                    console.log("Score loaded");

                    if (this.setting.noteColor !== "none") this.applyColors(score);
                    const first = score.masterBars[0];
                    this.tempo = score.tempo;
                    this.meter = first.timeSignatureNumerator + "/" + first.timeSignatureDenominator;
                    this.barCount = score.masterBars.length;

                    // Track
                    // -1: never picked; auto-select the preferred instrument track
                    if (trackID === -1) {
                        trackID = findPreferredTrack(score.tracks, this.setting.preferredInstrument)?.index ?? 0;
                    }
                    if (trackID < 0 || trackID >= score.tracks.length) {
                        trackID = 0;
                    }

                    this.selectedTrack = trackID;

                    this.applyScoreStyle(score);

                    this.visibleTracks = [trackID];
                    this.api.renderTracks([score.tracks[trackID]]);

                    // Always show tempo automation on the master bar
                    if (api.score.masterBars.length > 0 && api.score.masterBars[0].tempoAutomations.length > 0) {
                        api.score.masterBars[0].tempoAutomations[0].isVisible = true;
                    }

                    // Get key signature
                    const firstBar = this.api.score.tracks[trackID].staves[0].bars[0];
                    this.keySignature = getKeySignature(firstBar);

                    // Set Audio source
                    this.currentAudio = this.getConfig("audio", "synth");

                    // Metronome
                    this.enableMetronome = this.getConfig("enableMetronome", false);

                    // Count in
                    this.enableCountIn = this.getConfig("enableCountIn", false);

                    // Looping
                    this.isLooping = this.getConfig("isLooping", false);

                    // Speed
                    this.speed = 100;
                    this.speed = this.getConfig("speed", 100);

                    // Scroll Mode
                    // Force Smooth from horizontal tab
                    if (this.setting.scoreStyle === "horizontal-tab") {
                        this.scrollMode = ScrollMode.Smooth;
                    } else {
                        this.scrollMode = this.setting.scrollMode;
                    }

                    this.tracks = [];

                    // List all tracks
                    score.tracks.forEach((track) => {
                        let name = (track.name ?? "").trim();
                        if (!name) {
                            name = (track.shortName ?? "").trim();
                        }
                        if (!name) {
                            name = getInstrumentName(track.playbackInfo.program);
                        }
                        const staff = track.staves[0];
                        const strings = staff.stringTuning.tunings;
                        this.tracks.push({
                            tuning: strings.map((n) => alphaTab.model.Tuning.getTextForTuning(n, false)).join(" "),
                            capo: staff.capo,
                            notation: trackNotation(track),
                            supportsTab: track.staves.some(canTab),
                            kind: staff.isPercussion ? "drums" : strings.length ? strings.length + "-string" : "standard",
                            id: track.index,
                            volume: 100,
                            solo: false,
                            muted: false,
                            name,
                            program: track.playbackInfo.program,
                        });
                    });

                    this.selectedTrack = trackID;

                    this.enableBackingTrack = this.hasBackingTrack();

                    this.ready = true;
                    resolve(trackID);
                });

                this.api.playerFinished.on(() => {
                    if (!this.isLooping) {
                        this.playing = false;
                    } else if (this.enableCountIn) {
                        // Looping a highlighted range wraps back to its start and
                        // keeps playing; count in again before the next iteration.
                        const range = this.api.playbackRange;
                        if (range) {
                            this.api.tickPosition = range.startTick;
                        }
                        this.startPlayback();
                    }
                });
            });
        },

        saveCursor() {
            if (!this.cursorInitialized || !this.api) return;
            const tick = this.api.tickPosition;
            if (Number.isFinite(tick)) this.setConfig("cursorTick", tick);
        },

        destroyContainer() {
            this.saveCursor();
            this.cursorInitialized = false;
            this.api?.destroy();
            this.api = undefined;

            // Remove custom selection handles + restore alphaTab's default method
            this.selectionController?.clear();
            this.selectionController = null;

            // Reset states
            this.ready = false;
            this.playing = false;
            this.currentAudio = "synth";
            this.enableMetronome = false;
            this.enableCountIn = false;
            this.isLooping = false;
            this.speed = 100;
            this.scrollMode = ScrollMode.Continuous;
            this.youtube = {};
            this.simpleSyncSecond = -1;
            this.playbackRange = null;
            this.savedPlaybackRange = null;
            clearTimeout(this.playbackRangeRestoreTimer);
            this.playbackRangeRestoreTimer = undefined;
            countIn.cancel();
            this.isCountingIn = false;
            this.seekDownBeat = null;
        },

        simpleSync(offset) {
            // Apply sync points
            const syncPoints = [
                { "barIndex": 0, "barOccurence": 0, "barPosition": 0, "millisecondOffset": offset },
            ];
            this.api.score.applyFlatSyncPoints(syncPoints);
        },

        advancedSync(syncPointsText) {
            const syncPoints = convertAlphaTexSyncPoint(syncPointsText);
            this.api.score.applyFlatSyncPoints(syncPoints);
            console.log("Applying advanced sync points:", syncPoints);
        },

        // Style the score with custom colors
        applyColors(score) {
            let stringColors = {
                1: alphaTab.model.Color.fromJson("#bf3732"),
                2: alphaTab.model.Color.fromJson("#fff800"),
                3: alphaTab.model.Color.fromJson("#0080ff"),
                4: alphaTab.model.Color.fromJson("#e07b39"),
                5: alphaTab.model.Color.fromJson("#2A8E08"),
                6: alphaTab.model.Color.fromJson("#A349A4"),
            };

            if (this.setting.scoreColor === "light") {
                stringColors[2] = alphaTab.model.Color.fromJson("#b5a33a");
            }

            // traverse hierarchy and apply colors as desired
            for (const track of score.tracks) {
                for (const staff of track.staves) {
                    console.log(this.setting.noteColor, staff.stringTuning.tunings.length);

                    // Coloring 5string bass line for louis-bass-v
                    if (this.setting.noteColor === "louis-bass-v" && staff.stringTuning.tunings.length === 5) {
                        stringColors = {
                            1: alphaTab.model.Color.fromJson("#b1da68"),
                            2: alphaTab.model.Color.fromJson("#bf3732"),
                            3: alphaTab.model.Color.fromJson("#fff800"),
                            4: alphaTab.model.Color.fromJson("#0080ff"),
                            5: alphaTab.model.Color.fromJson("#e07b39"),
                        };
                    }

                    for (const bar of staff.bars) {
                        for (const voice of bar.voices) {
                            for (const beat of voice.beats) {
                                if (this.setting.noteColor !== "none") {
                                    for (const note of beat.notes) {
                                        note.style = new alphaTab.model.NoteStyle();
                                        note.style.colors.set(alphaTab.model.NoteSubElement.GuitarTabFretNumber, stringColors[note.string]);
                                    }
                                }
                            }
                        }
                    }
                }
            }
        },

        applyScoreStyle(score) {
            const style = this.setting.scoreStyle;
            if (style === "auto") return;
            for (const track of score.tracks) {
                for (const staff of track.staves) {
                    staff.showTablature = style !== "score" && canTab(staff);
                    staff.showStandardNotation = !staff.showTablature || style === "score-tab";
                    staff.showSlash = false;
                    staff.showNumbered = false;
                }
            }
        },

        toggleNotation(item, key) {
            const enabled = item.notation.includes(key);
            if (enabled && item.notation.length === 1) return;
            const track = this.api.score.tracks[item.id];
            for (const staff of track.staves) {
                staff[key] = !enabled && (key !== "showTablature" || canTab(staff));
            }
            item.notation = trackNotation(track);
            if (this.visibleTracks.includes(item.id)) this.api.render();
        },

        async initSocketIO() {
            if (this.socket) {
                this.socket.disconnect();
                this.socket = null;
            }
            this.socket = connectSocketIO();

            this.socket.on("connect", () => {
                console.log("Connected to server");
            });

            this.socket.on("disconnect", () => {
                console.log("Disconnected from server");
            });

            // Play
            this.socket.on("play", () => {
                this.play();
            });

            // Pause
            this.socket.on("pause", () => {
                this.pause();
            });

            // Seek
            this.socket.on("seek", (time) => {
                if (!this.api) {
                    return;
                }
                const diff = Math.abs(this.api.timePosition - time);
                console.log(this.api.timePosition, time, diff);
                if (diff < 100) {
                    return;
                }
                this.api.timePosition = time;
            });

            this.socket.on("no-audio", () => {
                this.currentAudio = "none";
            });
        },

        async audioYoutube(videoID) {
            this.currentAudio = "youtube-" + videoID;
            this.closeAllList();
        },

        async audioFile(filename) {
            this.currentAudio = "audio-" + filename;
            this.closeAllList();
        },

        async initAudio(filename) {
            if (!this.api) {
                return;
            }

            this.isInitializingAudio = true;
            this.closeAllList();

            const audioPlayer = this.$refs.audioPlayer;

            // Init the audio handler if not exists
            if (!this.audioHandler) {
                this.audioHandler = {
                    get backingTrackDuration() {
                        const duration = audioPlayer.duration;
                        return Number.isFinite(duration) ? duration * 1000 : 0;
                    },
                    get playbackRate() {
                        return audioPlayer.playbackRate;
                    },
                    set playbackRate(value) {
                        audioPlayer.playbackRate = value;
                    },
                    get masterVolume() {
                        return audioPlayer.volume;
                    },
                    set masterVolume(value) {
                        audioPlayer.volume = value;
                    },
                    seekTo(time) {
                        audioPlayer.currentTime = time / 1000;
                    },
                    play() {
                        audioPlayer.play();
                    },
                    pause() {
                        audioPlayer.pause();
                    },
                };

                let updateTimer = 0;
                const onTimeUpdate = () => {
                    // Synth output lacks updatePosition during source switches
                    this.api?.player?.output?.updatePosition?.(
                        audioPlayer.currentTime * 1000,
                    );
                };

                audioPlayer.addEventListener("timeupdate", onTimeUpdate);
                audioPlayer.addEventListener("seeked", onTimeUpdate);
                audioPlayer.addEventListener("play", () => {
                    window.clearInterval(updateTimer);
                    this.playing = true;
                    this.api?.play();
                    updateTimer = window.setInterval(onTimeUpdate, 50);
                });

                // state updates
                audioPlayer.addEventListener("pause", () => {
                    // If the audio ended, the "pause" event will also be triggered
                    // Ignore this, because we have "ended" event to handle it
                    if (audioPlayer.ended) {
                        return;
                    }

                    // Ignore the pause caused by restarting with a count-in,
                    // otherwise it would cancel the pending count-in playback.
                    if (this.isCountingIn) {
                        return;
                    }

                    console.log("[audioPlayer] paused");
                    this.playing = false;
                    this.api.pause();
                    window.clearInterval(updateTimer);
                });
                audioPlayer.addEventListener("ended", () => {
                    console.log("[audioPlayer] ended");

                    // If isLooping is true, seek to the beginning and play again
                    // Else just pause
                    if (this.isLooping) {
                        audioPlayer.currentTime = 0;
                        audioPlayer.play();
                    } else {
                        this.playing = false;
                        this.api.pause();
                        window.clearInterval(updateTimer);
                    }
                });
                audioPlayer.addEventListener("volumechange", () => {
                    if (this.currentAudio.startsWith("audio-")) this.setMaster(Math.round(audioPlayer.volume * 100));
                });
                audioPlayer.addEventListener("ratechange", () => {
                    this.api.playbackSpeed = audioPlayer.playbackRate;
                });
            }

            // Bug? If change to EnabledExternalMedia, and this.api.updateSettings(), this sync point can not be applied correctly.
            // So it must change to EnabledSynthesizer first, then change to EnabledExternalMedia
            this.api.settings.player.playerMode = alphaTab.PlayerMode.EnabledSynthesizer;
            this.api.updateSettings();

            let found = false;
            let syncMethod = null;
            let syncData = null;

            // Get offset from audioList
            for (const audio of this.audioList) {
                if (audio.filename === filename) {
                    this.audio = audio;
                    syncMethod = audio.syncMethod;
                    syncData = audio.syncMethod === "advanced" ? audio.advancedSync : audio.simpleSync;

                    if (audio.syncMethod === "advanced") {
                        this.advancedSync(audio.advancedSync);
                    } else {
                        this.simpleSync(audio.simpleSync);
                    }
                    found = true;
                    break;
                }
            }

            // Probably provided an audio file not in the list, switch to synth
            if (!found) {
                this.isInitializingAudio = false;
                notify({
                    type: "error",
                    title: "Error",
                    text: "Audio file not found, fallback to synth.",
                });
                this.currentAudio = "synth";
                return;
            }

            this.api.settings.player.playerMode = alphaTab.PlayerMode.EnabledExternalMedia;
            this.api.updateSettings();

            this.attachAudioHandler(this.audioHandler);

            const path = baseURL + `/api/tab/${this.tabID}/audio/${encodeURIComponent(filename)}`;

            audioPlayer.src = path;
            audioPlayer.load();
            audioPlayer.playbackRate = this.api.playbackSpeed;

            // Switching in an external audio element resets it to position 0,
            // which drags the cursor to the first bar. If a playback range is
            // highlighted, seek the cursor back to its start once the audio is
            // actually loaded (earlier seeks are ignored by the element).
            audioPlayer.addEventListener("loadeddata", () => this.seekToHighlightedRangeStart(), { once: true });
            audioPlayer.addEventListener("canplay", () => this.seekToHighlightedRangeStart(), { once: true });
            if (audioPlayer.readyState >= 1) {
                this.seekToHighlightedRangeStart();
            }

            this.pause();

            // Re-apply sync points after pause() completes (pause triggers playing watcher which calls updateSettings)
            await this.$nextTick();
            if (syncMethod === "advanced") {
                this.advancedSync(syncData);
            } else {
                this.simpleSync(syncData);
            }

            this.isInitializingAudio = false;
        },

        async initYoutube(videoID) {
            this.isInitializingAudio = true;
            this.closeAllList();

            if (!this.youtubePlayer) {
                await this.initYoutubePlayer();
            }

            // Bug? If change to EnabledExternalMedia, and this.api.updateSettings(), this sync point can not be applied correctly.
            // So it must change to EnabledSynthesizer first, then change to EnabledExternalMedia
            this.api.settings.player.playerMode = alphaTab.PlayerMode.EnabledSynthesizer;
            this.api.updateSettings();

            let found = false;
            let syncMethod = null;
            let syncData = null;

            // Get offset from youtubeList
            for (const yt of this.youtubeList) {
                if (yt.videoID === videoID) {
                    this.youtube = yt;
                    syncMethod = yt.syncMethod;
                    syncData = yt.syncMethod === "advanced" ? yt.advancedSync : yt.simpleSync;

                    if (yt.syncMethod === "advanced") {
                        this.advancedSync(yt.advancedSync);
                    } else {
                        this.simpleSync(yt.simpleSync);
                    }
                    found = true;
                    break;
                }
            }

            // Probably provided a video ID not in the list, switch to synth
            if (!found) {
                this.isInitializingAudio = false;
                notify({
                    type: "error",
                    title: "Error",
                    text: "YouTube video not found, fallback to synth.",
                });
                this.currentAudio = "synth";
                return;
            }

            this.api.settings.player.playerMode = alphaTab.PlayerMode.EnabledExternalMedia;
            this.api.updateSettings();

            this.attachAudioHandler(this.alphaTabYoutubeHandler);
            this.youtubePlayer.cueVideoById(videoID);
            this.youtubePlayer.setPlaybackRate(this.api.playbackSpeed);
            this.pause();

            // Re-apply sync points after pause() completes (pause triggers playing watcher which calls updateSettings)
            await this.$nextTick();
            if (syncMethod === "advanced") {
                this.advancedSync(syncData);
            } else {
                this.simpleSync(syncData);
            }

            this.isInitializingAudio = false;
        },

        async initYoutubePlayer() {
            const ytWarning = setTimeout(() => {
                notify({
                    type: "warning",
                    title: "Warning",
                    text: "If YouTube is taking too long to load, please refresh the page.",
                });
            }, 5000);

            this.$refs.youtube.innerHTML = "";

            const isScriptLoaded = typeof YT !== "undefined";
            console.log("isScriptLoaded:", isScriptLoaded);

            // Create playerElement inside this.$refs.youtube
            const playerElement = document.createElement("div");
            this.$refs.youtube.appendChild(playerElement);

            if (!isScriptLoaded) {
                const tag = document.createElement("script");
                tag.src = "https://www.youtube.com/player_api";
                const firstScriptTag = document.getElementsByTagName("script")[0];
                firstScriptTag.parentNode.insertBefore(tag, firstScriptTag);
                console.log("Loading YouTube API");

                const youtubeApiReady = Promise.withResolvers();
                window.onYouTubePlayerAPIReady = youtubeApiReady.resolve;
                await youtubeApiReady.promise;
                console.log("YouTube API ready");

                // Now Youtube Script is loaded
                // The YT object is now available globally, even if vue route changed. Be careful.
            } else {
                console.log("YouTube API already loaded");
            }

            const youtubePlayerReady = Promise.withResolvers();
            let currentTimeInterval = 0;
            const player = new YT.Player(playerElement, {
                height: "180",
                width: "320",
                //videoId: videoID,
                playerVars: { "autoplay": 0 }, // we do not want autoplay
                events: {
                    "onReady": (e) => {
                        youtubePlayerReady.resolve();
                    },

                    // when the player state changes we update alphatab accordingly.
                    "onStateChange": (e) => {
                        //
                        switch (e.data) {
                            case YT.PlayerState.PLAYING:
                                currentTimeInterval = window.setInterval(() => {
                                    this.api?.player?.output?.updatePosition?.(player.getCurrentTime() * 1000);
                                }, 50);
                                this.playing = true;
                                this.api?.play();
                                break;
                            case YT.PlayerState.ENDED:
                                window.clearInterval(currentTimeInterval);
                                this.playing = false;
                                this.api?.stop();
                                break;
                            case YT.PlayerState.PAUSED:
                                window.clearInterval(currentTimeInterval);
                                // Ignore the pause caused by restarting with a count-in,
                                // otherwise it would cancel the pending count-in playback.
                                if (this.isCountingIn) {
                                    break;
                                }
                                this.playing = false;
                                this.api?.pause();
                                break;
                            default:
                                break;
                        }
                    },
                    "onPlaybackRateChange": (e) => {
                        this.api.playbackSpeed = e.data;
                    },
                    "onError": (e) => {
                        youtubePlayerReady.reject(e);
                    },
                },
            });

            await youtubePlayerReady.promise;
            console.log("YouTube Player ready");

            let initialSeek = -1;
            const alphaTabYoutubeHandler = {
                get backingTrackDuration() {
                    return player.getDuration() * 1000;
                },
                get playbackRate() {
                    console.log("Get playback rate:", player.getPlaybackRate());
                    return player.getPlaybackRate();
                },
                set playbackRate(value) {
                    console.log("Set playback rate:", value);
                    player.setPlaybackRate(value);
                },
                get masterVolume() {
                    return player.getVolume() / 100;
                },
                set masterVolume(value) {
                    player.setVolume(value * 100);
                },
                seekTo(time) {
                    if (
                        player.getPlayerState() !== YT.PlayerState.PAUSED &&
                        player.getPlayerState() !== YT.PlayerState.PLAYING
                    ) {
                        initialSeek = time / 1000;
                    } else {
                        player.seekTo(time / 1000);
                    }
                },
                play() {
                    player.playVideo();
                    if (initialSeek >= 0) {
                        player.seekTo(initialSeek);
                        initialSeek = -1;
                    }
                },
                pause() {
                    player.pauseVideo();
                },
            };

            this.youtubePlayer = player;
            this.alphaTabYoutubeHandler = alphaTabYoutubeHandler;
            clearTimeout(ytWarning);
        },

        async audioSynth() {
            this.currentAudio = "synth";
            this.closeAllList();
        },

        async initSynth() {
            this.api.settings.player.playerMode = alphaTab.PlayerMode.EnabledSynthesizer;
            this.api.updateSettings();
            this.pause();
        },

        async audioBackingTrack() {
            if (!this.hasBackingTrack()) {
                notify({
                    type: "error",
                    title: "Error",
                    text: "No backing track found in this tab.",
                });
                return;
            }
            this.currentAudio = "backingTrack";
            this.closeAllList();
        },

        changeTrack(trackID) {
            this.showTracks([trackID]);
            if (window.innerWidth < 800) this.showTrackList = false;
        },

        timeLabel(ms) {
            const seconds = Math.floor((ms || 0) / 1000);
            return [Math.floor(seconds / 60), seconds % 60].map((n) => String(n).padStart(2, "0")).join(":");
        },

        async shareTab() {
            try {
                await navigator.clipboard.writeText(location.origin + location.pathname);
                notify({ type: "success", title: "Tab link copied" });
            } catch {
                window.prompt("Copy tab link", location.origin + location.pathname);
            }
        },

        showTracks(ids) {
            if (!ids.length) return;
            this.visibleTracks = ids;
            this.keySignature = getKeySignature(this.api.score.tracks[ids[0]].staves[0].bars[0]);
            this.selectedTrack = ids[0];
            this.setConfig("trackID", ids[0]);
            this.api.playbackRange = null;
            this.api.clearPlaybackRangeHighlight();
            this.api.renderTracks(ids.map((id) => this.api.score.tracks[id]));
        },

        toggleVisible(id) {
            const ids = this.visibleTracks.includes(id) ? this.visibleTracks.filter((i) => i !== id) : [...this.visibleTracks, id].sort((a, b) => a - b);
            this.showTracks(ids);
        },

        attachAudioHandler(handler) {
            this.api.player.output.handler = handler;
            // The player can become ready before the external output is attached.
            this.setMaster(this.master);
        },

        setMaster(value) {
            this.master = value;
            if (this.api) this.api.masterVolume = this.currentAudio === "none" ? 0 : value / 100;
        },

        updateNotation() {
            this.applyScoreStyle(this.api.score);
            for (const item of this.tracks) {
                item.notation = trackNotation(this.api.score.tracks[item.id]);
            }
            this.api.render();
        },

        updateDisplay() {
            this.api.settings.display.scale = this.setting.scale;
            this.api.updateSettings();
            this.api.render();
        },

        showList(type) {
            if (type === "track") {
                this.showTrackList = !this.showTrackList;
                this.showAudioList = false;
            } else {
                this.showAudioList = !this.showAudioList;
            }
        },

        closeAllList() {
            if (window.innerWidth < 800) this.showTrackList = false;
            this.showAudioList = false;
        },

        toggleSolo(item) {
            item.solo = !item.solo;
            this.api.changeTrackSolo([this.api.score.tracks[item.id]], item.solo);
        },

        toggleMute(item) {
            item.muted = !item.muted;
            this.api.changeTrackMute([this.api.score.tracks[item.id]], item.muted);
        },

        toggleVolume(item, volume) {
            item.volume = volume;
            this.applyTrackVolume(item);
        },

        applyTrackVolume(item) {
            const track = this.api?.score?.tracks[item.id];
            if (track && this.currentAudio === "synth") this.api.changeTrackVolume([track], item.volume / 100);
        },

        edit() {
            this.$router.push(`/tab/${this.tabID}/edit/info`);
        },

        hasBackingTrack() {
            return !!this.api.score.backingTrack;
        },

        setConfig(key, value) {
            localStorage.setItem(`tab-${this.tabID}-${key}`, JSON.stringify(value));
        },

        getConfig(key, defaultValue) {
            const value = localStorage.getItem(`tab-${this.tabID}-${key}`);
            if (value === null) {
                return defaultValue;
            }
            return JSON.parse(value);
        },

        async saveYoutube() {
            let res;
            try {
                res = await fetch(baseURL + `/api/tab/${this.tabID}/youtube/${this.youtube.videoID}`, {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify({
                        syncMethod: this.youtube.syncMethod,
                        simpleSync: this.youtube.simpleSync,
                        advancedSync: this.youtube.advancedSync,
                    }),
                });

                await checkFetch(res);
            } catch (e) {
                generalError(e);
            }
        },

        async saveAudio() {
            let res;
            try {
                res = await fetch(baseURL + `/api/tab/${this.tabID}/audio/${this.audio.filename}`, {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify({
                        syncMethod: this.audio.syncMethod,
                        simpleSync: this.audio.simpleSync,
                        advancedSync: this.audio.advancedSync,
                    }),
                });

                await checkFetch(res);
            } catch (e) {
                generalError(e);
            }
        },

        /**
         * Move the cursor to the previous/next bar.
         * @param steps Number of bars to move. Negative for previous bars.
         */
        moveToBar(steps) {
            try {
                if (!this.api || !this.api.score || !this.api.score.masterBars || this.api.score.masterBars.length === 0) {
                    return;
                }

                const masterBars = this.api.score.masterBars;
                const currentTick = Number(this.api.tickPosition ?? 0);
                let index = 0;
                for (let i = 0; i < masterBars.length; i++) {
                    const masterBarStart = masterBars[i].start ?? 0;
                    if (masterBarStart <= currentTick) {
                        index = i;
                    } else {
                        break;
                    }
                }

                let target = index + steps;
                if (target < 0) target = 0;
                if (target >= masterBars.length) target = masterBars.length - 1;

                const targetTick = masterBars[target].start ?? 0;
                this.api.tickPosition = targetTick;
            } catch (err) {
                console.error("moveToBar error:", err);
            }
        },
    },
});
</script>

<template>
    <div class="main" :class='{ "light": this.setting.scoreColor === "light" }'>
        <header class="tools">
            <router-link v-if="!demo" class="library" to="/" title="Tabs" aria-label="Tabs">
                <img src="/icon.svg" alt="" />
            </router-link>
            <div class="file" :title="tab.originalFilename || tab.title">
                <i></i>
                <div>
                    <h1>{{ tab.originalFilename || tab.title }}</h1>
                    <h2>{{ tab.title }} · {{ tab.artist }}</h2>
                </div>
            </div>
            <button v-if="!demo" title="Edit" @click="edit"><Code /><span>Editor</span></button>
            <div class="track-selector" ref="trackSelector">
                <button class="button" title="Tracks" :class="{ active: showTrackList }" @click="showList('track')"><ListMusic /><span>Tracks</span></button>
            </div>
            <div class="audio-selector" ref="audioSelector">
                <button class="button" title="Audio" :class="{ active: showAudioList }" @click="showList('audio')"><AudioLines /><span>Media sync</span></button>
            </div>
            <button ref="settingsButton" :class="{ active: showSettings }" :disabled="!ready" title="Settings" @click="showSettings = !showSettings"><SlidersHorizontal /><span>Settings</span></button>
            <div class="quick-settings" v-if="showSettings" ref="settingsPanel">
                <label>Zoom {{ Math.round(setting.scale * 100) }}%
                    <input type="range" min="0.5" max="2" step="0.1" v-model.number="setting.scale" @change="updateDisplay" />
                </label>
                <label v-if="setting.scoreStyle !== 'horizontal-tab'">Notation
                    <select v-model="setting.scoreStyle" @change="updateNotation">
                        <option value="score-tab">Score + Tab</option>
                        <option value="score">Score</option>
                        <option value="tab">Tab</option>
                        <option v-if="setting.scoreStyle === 'auto'" value="auto">Automatic</option>
                    </select>
                </label>
                <router-link to="/settings">All settings</router-link>
            </div>
            <router-link v-if="!demo" class="boxed new-tab" to="/new-tab" title="New Tab" aria-label="New Tab"><Plus /><span>New Tab</span></router-link>
            <button class="boxed" title="Share" @click="shareTab"><Link2 /><span>Share</span></button>
            <a class="export" v-if="!demo" :href="exportBase + '/api/tab/' + tabID + '/file'" title="Export original file"><Download /><span>Export</span></a>
        </header>

        <aside class="track-list" v-if="showTrackList" ref="trackList">
            <header>
                <ListMusic /> TRACKS
                <button @click="visibleTracks.length === tracks.length ? changeTrack(0) : showTracks(tracks.map(t => t.id))" :disabled="!ready">
                    {{ visibleTracks.length === tracks.length ? "Show first" : "Show all" }}
                </button>
                <button title="Close tracks" @click="showTrackList = false"><X /></button>
            </header>
            <div class="instruments">
                <div class="track" v-for="track in tracks" :key="track.id" :class="{ active: visibleTracks.includes(track.id) }">
                    <button :title="'Toggle ' + track.name" :aria-pressed="visibleTracks.includes(track.id)" @click="toggleVisible(track.id)">
                        <Eye v-if="visibleTracks.includes(track.id)" />
                        <EyeOff v-else />
                    </button>
                    <i></i>
                    <button class="instrument" @click="changeTrack(track.id)">
                        <span class="name">{{ track.name }}</span><small>{{ track.kind }}</small>
                    </button>
                    <button class="expand" :aria-expanded="expandedTrack === track.id" :title="'Volume and notation for ' + track.name"
                        @click="expandedTrack = expandedTrack === track.id ? null : track.id">
                        <ChevronDown />
                    </button>
                    <button class="mute" :disabled="currentAudio !== 'synth'" :aria-pressed="track.muted" :class="{ active: track.muted }" title="Mute" @click="toggleMute(track)">M</button>
                    <button class="solo" :disabled="currentAudio !== 'synth'" :aria-pressed="track.solo" :class="{ active: track.solo }" title="Solo" @click="toggleSolo(track)">S</button>
                    <label class="track-volume" v-if="expandedTrack === track.id">
                        <input type="range" min="0" max="100" step="1" :disabled="currentAudio !== 'synth'" :aria-label="track.name + ' volume'" :value="track.volume"
                            @input="toggleVolume(track, $event.target.valueAsNumber)" />
                        <span>{{ track.volume }}%</span>
                    </label>
                    <div v-if="expandedTrack === track.id && currentAudio !== 'synth'" class="mix-hint">
                        <button @click="audioSynth">Switch to Synth</button> for individual track volume.
                    </div>
                    <div v-if="expandedTrack === track.id" class="notation" role="group" aria-label="Notation">
                        <span>Notation</span>
                        <div>
                            <button
                                v-for="(label, key) in notationOptions"
                                :key="key"
                                :aria-pressed="track.notation.includes(key)"
                                :disabled="(key === 'showTablature' && !track.supportsTab) || (track.notation.length === 1 && track.notation.includes(key))"
                                @click="toggleNotation(track, key)"
                            >{{ label }}</button>
                        </div>
                    </div>
                </div>
            </div>
            <footer>
                <span>Tempo</span><b>♩ = {{ tempo }}</b><span>Time</span><b>{{ meter }}</b>
                <span>Key</span><b>{{ keySignature }}</b><span>Bars</span><b>{{ barCount }}</b>
                <span>Tuning</span><b :title="tracks[selectedTrack]?.tuning">{{ tracks[selectedTrack]?.tuning || "—" }}</b><span>Capo</span><b>{{ tracks[selectedTrack]?.capo || "—" }}</b>
            </footer>
        </aside>
        <div class="viewport" ref="viewport">
            <div ref="bassTabContainer" v-pre></div>
            <div :class='{ "yt-margin": currentAudio.startsWith("youtube-") }'></div>
        </div>
        <div class="toolbar" :class="{ 'auto-hide': setting.toolbarAutoHide }">
            <div class="scroll">
                <button title="Restart" @click="playFromHighlightedRange()" v-if="playbackRange"><RotateCcw /></button>
                <button class="transport" @click="playPause" :aria-label="playing ? 'Pause' : 'Play'">
                    <Pause v-if="playing" fill="currentColor" />
                    <Play v-else fill="currentColor" />
                </button>
                <button :disabled="!ready" title="Stop" @click="playing = false; api.stop()"><Square fill="currentColor" /></button>
                <time>{{ timeLabel(elapsed) }}</time>
                <div class="timeline">
                    <small>♩ = {{ tempo }}</small>
                    <input :disabled="!ready" aria-label="Seek" type="range" min="0" :max="duration || 1" :value="elapsed" @input="api.timePosition = $event.target.valueAsNumber" />
                    <div><span v-for="n in Math.min(8, barCount)" :key="n">{{ 1 + Math.floor((n - 1) * barCount / 8) }}</span></div>
                </div>
                <time>{{ timeLabel(duration) }}</time>
                <button title="Loop" @click="loop()" :class="{ active: isLooping }"><Repeat /></button>
                <button title="Count in" @click="countIn()" :class="{ active: enableCountIn }"><Timer /></button>
                <button title="Metronome" @click="metronome()" :disabled="currentAudio !== 'synth'" :class="{ active: enableMetronome, disabled: currentAudio !== 'synth' }"><Triangle /></button>
                <label class="select-percentage"><input type="number" min="0" max="1000" step="1" aria-label="Speed" v-model="speed" />%</label>
                <label
                    class="master"><Volume2 /><input type="range" min="0" max="100" :value="master" :disabled="currentAudio === 'none'" aria-label="Master volume" @input="setMaster($event.target.valueAsNumber)" />{{ master }}</label>
            </div>
            <div class="audio-list list" v-if="showAudioList" ref="audioList">
                <div class="p-2 text-end list-header">
                    <button title="Close audio" @click="showAudioList = false"><X /></button>
                </div>

                <div class="audio item" @click="audioSynth" :class='{ active: currentAudio === "synth" }'>
                    <div class="name">Synth</div>
                </div>

                <div class="audio item" @click="audioBackingTrack" :class='{ active: currentAudio === "backingTrack" }' v-if="enableBackingTrack">
                    <div class="name">Embedded Backing Track</div>
                </div>

                <div class="audio item" @click="audioYoutube(youtube.videoID)" v-for="youtube in youtubeList" :key="youtube.id" :class='{ active: currentAudio === "youtube-" + youtube.videoID }'>
                    <div class="name">Youtube: {{ youtube.videoID }}</div>
                </div>

                <div class="audio item" @click="audioFile(audio.filename)" v-for="audio in audioList" :key="audio.filename" :class='{ active: currentAudio === "audio-" + audio.filename }'>
                    <div class="name">{{ audio.filename }}</div>
                </div>

                <!-- No Audio -->
                <div
                    class="audio item"
                    @click='currentAudio = "none";
                    closeAllList()'
                    :class='{ active: currentAudio === "none" }'
                >
                    <div class="name">No Audio (Mute)</div>
                </div>

                <div class="ms-4 me-4 mt-3 mb-3" v-if="!demo">
                    <router-link :to="`/tab/${tab.id}/edit/audio`">Add Youtube or Audio File...</router-link>
                </div>
            </div>

            <!-- USE v-show, because youtube player is not vue  -->
            <div v-show='currentAudio.startsWith("youtube-") || currentAudio.startsWith("audio-")' class="player-container">
                <!-- Simple sync edit -->
                <div class="sync-offset ps-3 pe-3 p-2" v-if='syncMethod === "simple" && !demo &&  setting.showSyncOffset'>
                    Sync Offset: <input type="number" class="form-control" min="-100000" max="100000" step="0.1" v-model="simpleSyncSecond" /> s
                </div>

                <!-- Youtube Player -->
                <div v-show='currentAudio.startsWith("youtube-")'>
                    <div ref="youtube" class="player"></div>
                </div>

                <!-- Audio Player -->
                <audio ref="audioPlayer" class="player" controls v-show='currentAudio.startsWith("audio-")' hidden></audio>
            </div>
        </div>
    </div>
</template>

<style scoped lang="scss">
@import "../styles/vars.scss";

$toolbar-height: 60px;
$youtube-height: 200px;

.toolbar {
    .player-container {
        position: absolute;
        bottom: 100%;
        right: 0;
        display: flex;

        // align bottom
        align-items: flex-end;

        white-space: nowrap;

        .player {
            height: 180px;
        }

        .sync-offset {
            color: white;
            display: flex;
            align-items: center;
            background-color: $dark1;

            input {
                margin: 0 5px;
                background-color: #32393e;
                border: 1px solid #555b60;
                color: white;
            }
        }
    }
}

@import "../styles/player.scss";
</style>
