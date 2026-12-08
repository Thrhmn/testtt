# 3D Model Viewer

Browser-only viewer for structural/BIM models. Open the site, drop a file, inspect it. No backend, no uploads: files are read locally via the File API and Blob URLs.

| Format | Engine | Notes |
|---|---|---|
| `.xkt` (converted IFC) | xeokit SDK 2.6.114 | BIM metadata/property sets come from the XKT file |
| `.glb` (e.g. SketchUp export) | Three.js r160 | node names, `userData`/extras, geometry stats |
| `.gltf` | Three.js | only self-contained files (embedded buffers); no Draco/Meshopt |

The app does **not** convert IFC/SKP. Convert IFC to XKT with xeokit's `xeokit-convert` first.

## Run locally
ES modules need HTTP (not `file://`):
```
cd model-viewer
python -m http.server 8080   # open http://localhost:8080
```

## Deploy to GitHub Pages
1. Put the contents of this folder in the repo root (or `/docs`).
2. Settings → Pages → Deploy from branch → `main` / root (or `/docs`).
3. Open `https://<user>.github.io/<repo>/`.

Libraries and the font load from jsDelivr / Google Fonts (pinned versions in `index.html`'s import map). To work fully offline, download those files into the repo and point the import map at them.

## Usage
- **Orbit** one-finger drag / left mouse; **zoom** pinch / wheel; **pan** two-finger drag / right mouse.
- **Tap** an object to select; properties appear in the *Properties* tab. Fields missing from the file show "Not Available".
- **Hide / Isolate / Show all**, per-node visibility checkboxes in *Tree*.
- **Measure**: enable, tap two surface points; distances in mm in the scene and in the *Measure* tab. Set the correct **Model units** in the *Model* tab (default metres) or values will be wrong.
- **Section**: axis, position and side in the *Section* tab.
- Limits: edit `CONFIG` at the top of `js/app.js` (max file size, warning thresholds).

## Structure
`js/app.js` UI/state · `js/xkt-adapter.js` and `js/glb-adapter.js` implement the same interface (load, select, hide/isolate, section, pick, tree, props).

## Known limits
- Not tested with real Tekla/SketchUp models or on physical Android devices yet; do that before relying on it (Phase 4).
- Measurements snap to picked surface points, not vertices/edges.
- Picking in GLB ignores the section plane for hidden-side hits only approximately.
- Large models are loaded as-is; the app warns on big files but does no optimization. Ortho zoom in xeokit is best-effort.
- Profile/length/material appear only if exported into the file (Tekla/IFC property sets or glTF extras).
