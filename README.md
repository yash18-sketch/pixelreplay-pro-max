# PixelReplay Pro Max 🎨

A premium 16×16 pixel art studio built using Vanilla HTML, CSS, and JavaScript.

## Features

- 16×16 pixel art grid (256 DOM cells)
- Click-and-drag painting using Pointer Events
- Custom color picker and color palettes
- Pencil and Eraser tools
- Undo and Redo with keyboard shortcuts
- Branching history management
- Animated Time-Lapse Replay
- Replay speed controls
- LocalStorage persistence
- Mirror Mode
- Flood Fill
- Eyedropper
- Zoom controls
- PNG and SVG export
- CSS and JSON export
- Responsive interface

## Technologies Used

- HTML5
- CSS3
- Vanilla JavaScript
- DOM Grid
- Pointer Events
- LocalStorage API

## Project Structure

```text
pixelreplay-pro-max/
├── index.html
├── styles.css
├── README.md
└── js/
    ├── app.js
    ├── engine.js
    ├── export.js
    ├── replay.js
    └── state.js
```

## How to Run

1. Download or clone the repository.
2. Open `index.html` in a modern browser.
3. Start creating pixel art.

## Undo and Redo Architecture

Each painting stroke is recorded as a transaction containing cell changes.

Each change stores:
- Cell index
- Previous color (`before`)
- New color (`after`)

Repeated visits to the same cell during one stroke should preserve its original `before` value. A new edit after undo clears the redo branch.

## Time-Lapse Replay

Replay uses a chronological action history separate from the undo/redo stack.

It reconstructs artwork from a blank board and supports playback speed controls.

Editing is disabled during playback. Clearing the board must cancel active replay timers and reset replay state.

## Persistence

Artwork and supported editor state are saved using LocalStorage so work can survive a browser refresh.

## Export

The application supports artwork export in the formats implemented by the project, including PNG, SVG, CSS, and JSON.

## Testing

Verify the following:

- Exactly 256 grid cells are rendered.
- Painting works with click and drag.
- Undo and Redo work correctly.
- New edits clear the redo branch.
- Replay reconstructs artwork in order.
- Replay speed changes work during playback.
- Clear Board resets artwork and replay.
- Refresh preserves saved artwork.
- Browser console has no errors.

## Official Task Questions

### Q1. What data is pushed to undoStack after a 5-cell stroke?

One transaction containing the unique changed cells. Each cell change stores its index, original color (`before`), and final color (`after`). A Map keyed by cell index prevents revisiting a cell from overwriting its original color.

### Q2. Why use a separate replay log?

The replay timeline represents chronological drawing actions, while undoStack and redoStack manage editing history. Replay speed changes update the playback interval without changing the artwork history. Clearing the board cancels timers and resets replay state.

---

**PixelReplay Pro Max — Create. Replay. Reimagine.**