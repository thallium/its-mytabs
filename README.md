<div align="center">
    <img src="./frontend/public/icon.svg" width="88" alt="It's MyTabs" />
</div>

# It's MyTabs

It's MyTabs is a self-hosted guitar and bass tab library and practice player. Open a score in your browser, choose the parts you want to hear, and loop a passage at your own pace. This fork of
[Louis Lam's It's MyTabs](https://github.com/louislam/its-mytabs) uses [alphaTab](https://github.com/CoderLine/alphaTab) for notation and playback.

![Player showing the track mixer, notation options and score](docs/player.png)

## Before you run it

> [!WARNING]
> This fork has **no sign-in or private tabs**. Anyone who can reach the server can read, download, change and delete every tab, including previously private tabs. They can also control playback and
> change shared settings. Sharing a link does not limit access to one tab. Keep the server on a trusted network or put it behind an authenticated reverse proxy.

The examples below restrict access to the host computer. Open [localhost:47777](http://localhost:47777) after startup.

## Run with Docker Compose

Save this as `compose.yaml` in an empty directory. The [repository's Compose file](compose.yaml) still points to the upstream Docker Hub image. Use the image below for this fork.

```yaml
services:
    app:
        image: ghcr.io/thallium/its-mytabs:master
        ports:
            - "127.0.0.1:47777:47777"
        volumes:
            - ./data:/app/data
        restart: unless-stopped
```

```sh
docker compose up -d
```

To update, run `docker compose pull` followed by `docker compose up -d`. Back up the entire `data` directory before upgrading. It contains the library, audio files and server settings.

The [image workflow](.github/workflows/publish-image.yml) runs on pushes to `master` and builds for Linux AMD64 and ARM64. Use `master` for the latest successful build or `sha-<full-commit-sha>` to
pin a specific build. To allow other devices on a trusted network, change the port mapping to `"47777:47777"`.

## Run from source

Install Git and [Deno 2](https://deno.com/), then run the following from a terminal.

```sh
git clone https://github.com/thallium/its-mytabs.git
cd its-mytabs
deno task setup
```

Create a `.env` file in the repository root with the following line, then run `deno task start`.

```ini
MYTABS_HOST=127.0.0.1
```

After pulling changes, rerun `deno task setup` to rebuild the frontend before restarting the server.

| Variable                | Default        | Purpose                                               |
| ----------------------- | -------------- | ----------------------------------------------------- |
| `MYTABS_HOST`           | All interfaces | Address the server listens on when running directly   |
| `MYTABS_PORT`           | `47777`        | HTTP port                                             |
| `MYTABS_LAUNCH_BROWSER` | `true`         | Set to `false` to skip opening the browser on startup |
| `DATA_DIR`              | `./data`       | Location of the library and server settings           |

## Library

![Library with search, recent tabs and favorites](docs/library.png)

- Choose **New Tab** to upload up to 10 files at once or create an empty guitar or bass tab. Supported extensions are `.gp`, `.gpx`, `.gp3`, `.gp4`, `.gp5`, `.musicxml` and `.capx`.
- Search by title or artist, star favorites, or open a recently played tab. Enable **Group tabs by Artist** in Settings to organize the list.
- Use the pencil button to edit a title or artist, replace the tab file, or attach audio. Use **Export** in the player to download the original file.
- Click the guitar-pick logo to return to the library. **Share** copies a link to the tab. It does not include your cursor position.

## Practice and playback

- **Tracks and notation** — Show one or more tracks. Expand a track to combine Score, Tab, Slash and Numbered notation. Tablature requires a compatible instrument.
- **Mixer** — With the synthesizer selected, adjust each track from 0 to 100%, mute parts or solo several tracks together. The master slider controls overall volume.
- **Practice a passage** — Drag across the score to select a range, adjust its handles and enable looping. Change playback speed, add a count-in or turn on the metronome.
- **Resume** — Reopening a tab in the same browser restores its saved cursor position and scrolls to the beat. Playback stays paused. Press Stop to return to the beginning.
- **Appearance** — Choose light or dark under **Settings → App and score color**. The theme applies to the library, player, upload and edit screens. Settings also control scrolling, cursor style, note
  colors, display scale and preferred instrument.

### Play along with a recording

Click the pencil in the library and open **Youtube & Audio files** to attach an MP3, OGG, FLAC or YouTube video. Use Simple Sync to align the first bar or Advanced Sync for multiple sync points.
Scores with an embedded backing track can also use it for playback. If YouTube refuses to play on a private IP address, try `localhost` on the server computer.

The synth mixer controls individual MIDI parts. To practice over a recording with an instrument removed, use the audio editor's separation or mute controls. The first separation may need to download
the Demucs model and ONNX Runtime to the server.

### Keyboard shortcuts

| Key   | Action                                                                                |
| ----- | ------------------------------------------------------------------------------------- |
| Space | Play or pause                                                                         |
| ← / → | Move to the previous or next bar                                                      |
| ↑     | Restart the selected range, or use the same start point as S when nothing is selected |
| S     | Start up to two bars before the first bar containing notes on the selected track      |

### Local and shared settings

Browser preferences stay local until you choose **Save to Server** or **Load from Server** in Settings. Loading replaces your local preferences. Saving replaces the shared defaults for everyone who
loads them. When upgrading from the account-based version, the server imports the previous account's settings if shared settings are absent.

## Development

From the repository root, run `deno install` and `deno task install-deps`, then `deno task dev`. Open the URL printed by Vite for hot reload. The development frontend listens on all interfaces and
expects the backend on port 47777.

```sh
deno task check
deno task test
(cd frontend && deno run -A npm:@playwright/test install chromium)
deno task e2e
```

The [Deno Check workflow](.github/workflows/deno-check.yml) runs on pushes and pull requests to `master`. For the full browser suite, install Firefox and WebKit through Playwright as well, then run
`deno task e2e-all`.

## Credits and license

Original project by [Louis Lam](https://github.com/louislam/its-mytabs). The player interface is inspired by the [alphaTab Playground](https://alphatab.net/playground). The bundled demo is a bass
arrangement of “Hare no Hi ni” (ハレの日に) by Reira Ushio (汐れいら).

The application is available under the [MIT License](LICENSE).
