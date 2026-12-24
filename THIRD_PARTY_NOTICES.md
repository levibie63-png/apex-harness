# Third-Party Notices

Apex Harness incorporates the following direct open-source runtime dependencies. All copyright notices and license terms remain the property of their respective authors.

## Direct Runtime Dependencies

| Package | Version | License | Purpose |
| --- | --- | --- | --- |
| `dompurify` | `3.5.2` | `MPL-2.0 OR Apache-2.0` | HTML sanitization for rendered Markdown in the desktop UI |
| `highlight.js` | `11.13.0` | `BSD-3-Clause` | Syntax highlighting for code blocks |
| `lucide-react` | `1.95.0` | `ISC` | UI icon components |
| `marked` | `18.4.4` | `MIT` | Markdown parsing for UI rendering and HTML session exports |
| `react` | `19.3.1` | `MIT` | Desktop user interface framework |
| `react-dom` | `19.3.1` | `MIT` | React DOM renderer |

## Runtime Platform & Build Toolchain (Dev / Packaging Dependencies)

| Package | Version | License | Purpose |
| --- | --- | --- | --- |
| `electron` | `45.8.2` | `MIT` | Desktop shell, native OS integration, and `safeStorage` |
| `electron-builder` | `26.18.0` | `MIT` | Desktop packaging (Windows NSIS installer) |
| `esbuild` | `0.28.2` | `MIT` | Main and preload bundling |
| `typescript` | `7.1.2` | `Apache-2.0` | Static type checking |
| `vite` | `8.4.5` | `MIT` | Renderer bundling |
| `@vitejs/plugin-react` | `6.4.0` | `MIT` | React transform plugin for Vite |

## License Notes

- `dompurify` is dual-licensed under `MPL-2.0 OR Apache-2.0`. Apex Harness uses it under the `Apache-2.0` option (compatible with both permissive Apache-2.0 and MIT projects; notice preservation required when redistributing binaries).
- Electron bundles Chromium, Node.js, and third-party libraries whose license notices are included in Electron's `LICENSES.chromium.html` and `LICENSE` files distributed with packaged builds.
- Complete transitive dependency license metadata can be inspected from `package-lock.json` or installed `node_modules/*/LICENSE*` files.
