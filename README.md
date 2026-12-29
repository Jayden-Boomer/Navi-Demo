# Navi Demo

An interactive indoor-navigation prototype with simulated spoken replies,
mapped routing, recovery scenarios, and optional browser speech output.

Live demo: https://jayden-boomer.github.io/Navi-Demo/

## Project files

The demo follows the Navi website's static file structure:

| Path | Purpose |
| --- | --- |
| `index.html` | Accessible page markup and references to the external files. |
| `styles.css` | Layout, responsive rules, visual states, and map zoom styling. |
| `script.js` | Routing and navigation logic, simulated input, speech, storage, and interactive map rendering. |
| `Images/icons.svg` | Shared SVG symbols, including the phone status indicators. |
| `Images/select-chevron.svg` | Dropdown indicator used by the stylesheet. |

Icons use relative SVG references so their colors still follow the surrounding
interface. The journey map is drawn by `script.js` as the trip changes.

## Run locally

Serve the project directory over HTTP so external SVG references load normally:

```sh
python -m http.server 8000
```

Open http://localhost:8000/. GitHub Pages serves the same files without a build
step. Deploy the whole directory, including `Images/`, rather than only the HTML
file. Camera and microphone input are simulated; audible guidance depends on
an available browser voice.
