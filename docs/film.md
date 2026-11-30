# Film production

The introduction follows the bundled M4 capture, especially block 3, request 27. The browser sequence drives the published interface, and the decision frames read the same stored events. The verification frame displays actual output from the CLI in table mode. The project created its visuals, sound and caption tracks for this film.

To regenerate the cut, install FFmpeg and the browser recording dependencies. Keep the local server running in the first terminal.

```sh
npm ci
npx playwright install chromium ffmpeg
npm run build
npm start
```

In a second terminal, run the capture and assembler. English and simplified Chinese caption tracks live in `web/media`.

```sh
node scripts/capture-film.mjs captures/film
python3 scripts/assemble-film.py captures/film web/media
```
