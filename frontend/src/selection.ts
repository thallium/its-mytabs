import * as alphaTab from "@coderline/alphatab";
import { play } from "@foleyjs/core";

type Beat = alphaTab.model.Beat;
type AlphaTabApi = alphaTab.AlphaTabApi;
type PlaybackHighlightChangeEventArgs = alphaTab.PlaybackHighlightChangeEventArgs;
// Repeat-aware bar starts are not yet exposed on the public score model.
interface SelectionInternals {
    _tickCache?: {
        getMasterBarStart(masterBar: unknown): number;
    };
}

export interface SelectionController {
    clear(): void;
    /** Whether the beat is inside the locked selection (all beats when unlocked). */
    isWithinSelection(beat: Beat): boolean;
}

type DragType = "start" | "end";

function getRelativePosition(parent: HTMLElement, e: MouseEvent | PointerEvent) {
    const parentPos = parent.getBoundingClientRect();
    const parentLeft = parentPos.left + parent.ownerDocument.defaultView.pageXOffset;
    const parentTop = parentPos.top + parent.ownerDocument.defaultView.pageYOffset;
    return {
        relX: e.pageX - parentLeft,
        relY: e.pageY - parentTop,
    };
}

/**
 * Find the beat under the pointer. Mirrors the alphaTab playground example:
 * only snap to a beat when the pointer is over its whitespace area so the
 * handles feel like they grab the beat boundary.
 */
function getBeatFromEvent(container: HTMLElement, api: AlphaTabApi, e: MouseEvent | PointerEvent): Beat | undefined {
    const { relX, relY } = getRelativePosition(container, e);
    const beat = api.boundsLookup?.getBeatAtPos(relX, relY);
    if (!beat) {
        return undefined;
    }
    const bounds = api.boundsLookup!.findBeat(beat);
    if (!bounds) {
        return undefined;
    }
    const visualBoundsEnd = bounds.visualBounds.x + bounds.visualBounds.w;
    const realBoundsEnd = bounds.realBounds.x + bounds.realBounds.w;
    if (relX < visualBoundsEnd || relX > realBoundsEnd) {
        return undefined;
    }
    return beat;
}

function getBeatTick(api: AlphaTabApi, beat: Beat): number {
    const internal = api as unknown as SelectionInternals;
    const tickCache = internal._tickCache;
    const masterBar = beat.voice?.bar?.masterBar;
    if (tickCache?.getMasterBarStart && masterBar) {
        return tickCache.getMasterBarStart(masterBar) + beat.playbackStart;
    }
    return beat.absolutePlaybackStart;
}

/** Whether `beat` falls within the selection [startTick, endTick). */
function isInsideSelection(api: AlphaTabApi, start: Beat, end: Beat, beat: Beat): boolean {
    const tick = getBeatTick(api, beat);
    const startTick = getBeatTick(api, start);
    const endTick = getBeatTick(api, end) + end.playbackDuration;
    return tick >= startTick && tick < endTick;
}

/**
 * Selection UI for the AlphaTab score:
 * - Once a range is selected it is locked: dragging the score can no longer
 *   replace it, and a plain click only seeks the cursor without clearing it.
 * - Start/end drag handles at the highlight edges expand the locked range.
 * - A close button (top-right of the last bar) is the only way to clear it.
 */
export function setupSelection(container: HTMLElement, api: AlphaTabApi): SelectionController {
    const wrapper = document.createElement("div");
    wrapper.className = "at-selection-handles";

    const startHandle = document.createElement("div");
    startHandle.className = "at-selection-handle at-selection-handle-start";
    wrapper.appendChild(startHandle);

    const endHandle = document.createElement("div");
    endHandle.className = "at-selection-handle at-selection-handle-end";
    wrapper.appendChild(endHandle);

    const closeButton = document.createElement("div");
    closeButton.className = "at-selection-close";
    wrapper.appendChild(closeButton);

    container.appendChild(wrapper);

    const player = api.settings.player;
    const allowSelection = player.enablePlaybackRangeSelection;
    const allowSeek = player.enableSeekToClick;

    /** The locked selection that must not be replaced by a new score drag. */
    let lockedStart: Beat | undefined;
    let lockedEnd: Beat | undefined;
    let isLocked = false;
    /** True while a mouse gesture on the score (down..up) is in progress. */
    let isScoreDrag = false;
    let dragging: DragType | undefined;

    function lockSelection(start: Beat, end: Beat) {
        lockedStart = start;
        lockedEnd = end;
        isLocked = true;
        // Keep alphaTab from starting a replacement selection on mouse down.
        // The handles can still commit a range through the public API.
        player.enablePlaybackRangeSelection = false;
    }

    function unlockSelection() {
        lockedStart = undefined;
        lockedEnd = undefined;
        isLocked = false;
        player.enablePlaybackRangeSelection = allowSelection;
        player.enableSeekToClick = allowSeek;
    }

    function hideHandles() {
        startHandle.classList.remove("active");
        endHandle.classList.remove("active");
        closeButton.classList.remove("active");
    }

    function positionHandles(e: PlaybackHighlightChangeEventArgs) {
        if (!e.startBeat || !e.endBeat || !e.startBeatBounds || !e.endBeatBounds) {
            hideHandles();
            return;
        }

        const startBounds = e.startBeatBounds;
        const endBounds = e.endBeatBounds;

        // Replicate alphaTab's own start/end X logic so the handles line up
        // exactly with the edges of the rendered highlight (bar-edge for the
        // first/last beat of a bar, beat-edge otherwise).
        const startX = startBounds.beat.index === 0 ? startBounds.barBounds.masterBarBounds.realBounds.x : startBounds.realBounds.x;
        const endX = endBounds.beat.index === endBounds.beat.voice.beats.length - 1
            ? endBounds.barBounds.masterBarBounds.realBounds.x + endBounds.barBounds.masterBarBounds.realBounds.w
            : endBounds.realBounds.x + endBounds.realBounds.w;
        const barTop = endBounds.barBounds.masterBarBounds.visualBounds.y;
        const barHeight = endBounds.barBounds.masterBarBounds.visualBounds.h;

        startHandle.classList.add("active");
        startHandle.style.left = `${startX}px`;
        startHandle.style.top = `${startBounds.barBounds.masterBarBounds.visualBounds.y}px`;
        startHandle.style.height = `${startBounds.barBounds.masterBarBounds.visualBounds.h}px`;

        endHandle.classList.add("active");
        endHandle.style.left = `${endX}px`;
        endHandle.style.top = `${barTop}px`;
        endHandle.style.height = `${barHeight}px`;

        closeButton.classList.add("active");
        closeButton.style.left = `${endX - 26}px`;
        closeButton.style.top = `${barTop - 28}px`;
    }

    function onHighlightChanged(e: PlaybackHighlightChangeEventArgs) {
        const hasSelection = !!e.startBeat && !!e.endBeat;

        if (isScoreDrag && !isLocked) {
            lockedStart = e.startBeat;
            lockedEnd = e.endBeat;
            positionHandles(e);
            return;
        }

        // Handle drags, programmatic ranges and commits
        if (hasSelection) {
            lockSelection(e.startBeat!, e.endBeat!);
        } else {
            // A zero-width highlight (e.g. a handle dragged onto the other
            // handle) would otherwise unlock and leave the player range
            // invisible; during a handle drag keep the last valid selection.
            if (dragging !== undefined) {
                return;
            }
            unlockSelection();
        }
        positionHandles(e);
    }

    api.playbackRangeHighlightChanged.on(onHighlightChanged);

    function onBeatMouseDown(beat: Beat) {
        isScoreDrag = true;
        if (isLocked && lockedStart && lockedEnd) {
            player.enableSeekToClick = allowSeek && isInsideSelection(api, lockedStart, lockedEnd, beat);
            if (!player.enableSeekToClick) play("error");
        }
    }

    function onBeatMouseUp() {
        isScoreDrag = false;
        player.enableSeekToClick = allowSeek;
        if (!isLocked && api.playbackRange && lockedStart && lockedEnd) {
            lockSelection(lockedStart, lockedEnd);
        }
    }
    api.beatMouseDown.on(onBeatMouseDown);
    api.beatMouseUp.on(onBeatMouseUp);

    function onPointerDown(type: DragType, e: PointerEvent) {
        e.preventDefault();
        dragging = type;
        (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
        document.body.classList.add("at-selection-handle-drag");
    }

    function onPointerMove(e: PointerEvent) {
        if (!dragging) {
            return;
        }
        e.preventDefault();
        if (!isLocked || !lockedStart || !lockedEnd) {
            return;
        }
        const beat = getBeatFromEvent(container, api, e);
        if (!beat) {
            return;
        }
        if (dragging === "start") {
            // The start handle must never reach or pass the end handle
            if (getBeatTick(api, beat) >= getBeatTick(api, lockedEnd)) {
                const prev = lockedEnd.previousBeat;
                if (prev) {
                    api.highlightPlaybackRange(prev, lockedEnd);
                }
                return;
            }
            api.highlightPlaybackRange(beat, lockedEnd);
        } else {
            // The end handle must never reach or pass the start handle
            if (getBeatTick(api, beat) <= getBeatTick(api, lockedStart)) {
                const next = lockedStart.nextBeat;
                if (next) {
                    api.highlightPlaybackRange(lockedStart, next);
                }
                return;
            }
            api.highlightPlaybackRange(lockedStart, beat);
        }
    }

    function onPointerUp(e: PointerEvent) {
        if (!dragging) {
            return;
        }
        e.preventDefault();
        api.applyPlaybackRangeFromHighlight();
        dragging = undefined;
        document.body.classList.remove("at-selection-handle-drag");
    }

    for (
        const [handle, type] of [
            [startHandle, "start"],
            [endHandle, "end"],
        ] as const
    ) {
        handle.addEventListener("pointerdown", (e) => onPointerDown(type, e));
        handle.addEventListener("pointermove", onPointerMove);
        handle.addEventListener("pointerup", onPointerUp);
        handle.addEventListener("pointercancel", onPointerUp);
    }

    closeButton.addEventListener("pointerdown", (e) => e.preventDefault());
    closeButton.addEventListener("click", () => {
        unlockSelection();
        api.playbackRange = null;
        api.clearPlaybackRangeHighlight();
    });

    return {
        isWithinSelection(beat: Beat): boolean {
            if (!isLocked || !lockedStart || !lockedEnd) {
                return true;
            }
            return isInsideSelection(api, lockedStart, lockedEnd, beat);
        },
        clear() {
            api.playbackRangeHighlightChanged.off(onHighlightChanged);
            api.beatMouseDown.off(onBeatMouseDown);
            api.beatMouseUp.off(onBeatMouseUp);
            unlockSelection();
            document.body.classList.remove("at-selection-handle-drag");
            wrapper.remove();
        },
    };
}
