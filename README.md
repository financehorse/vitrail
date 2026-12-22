# Vitrail

A stained-glass falling-block puzzle game for Windows.

**Play:** the built game is not stored in this repository. With Node 22 or newer installed, make it once:

```
npm install
node node_modules/electron/install.js
npm run package
```

Then open `release/Vitrail-win32-x64/Vitrail.exe`. Keep that whole folder together; the game needs the files beside it.

## Controls (all can be changed in Settings)

| Key | Action |
|---|---|
| ← → | Move |
| ↓ | Soft drop |
| Space | Hard drop |
| ↑ or X / Z | Rotate right / left |
| A | Rotate 180° |
| C | Hold |
| Esc or P | Pause |
| R | Restart (at once in Sprint, asks elsewhere) |
| F11 | Fullscreen |

Scores and settings are saved in `%APPDATA%\Vitrail`, with an error log in `vitrail.log` there.

## Development

Needs Node 22 or newer.

| Command | What it does |
|---|---|
| `npm install`, then `node node_modules/electron/install.js` | Set up |
| `npm start` | Build and run |
| `npm test` | Game logic, save and sound tests |
| `npm run test:e2e` | Drive the real app with a keyboard (build first) |
| `npm run package` | Rebuild the Windows app |

`src/core` is the whole game with no drawing, sound or clock, advanced one millisecond at a time.
Everything else watches the events it emits.
