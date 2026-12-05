# Web panel

The React panel uses `uhttpd` and `rpcd` on the router. Network and service settings use UCI staging, a review step and a timed rollback. For local development, Vite runs an in-memory router with its own device state.

## Run locally

Use Node.js 22.12 or later. From the repository root, run the following commands.

```sh
npm --prefix panel ci
npm --prefix panel run dev
```

Open <http://localhost:5190> and sign in with `root` and `demo`. Restarting the development server resets the simulated device. To connect the development UI to a real device, set `ROUTER_URL` when starting Vite. In that mode, settings and operations apply to the selected router.

## Wallpapers and glass

Five static wallpapers ship with the panel. Red Leaves and Ginkgo use the original photographs. Prism and Blue Wave are gradients rendered in code. Plain is a warm grey. The full-size artwork is available in [design-assets/wallpapers](../design-assets/wallpapers/).

The picker appears on the sign-in page and in the signed-in panel. Select `+` to choose a local image. The browser corrects its orientation, scales it to at most 2560 pixels on the long edge and stores a copy in IndexedDB for the next visit. The panel computes a luminance map for each wallpaper to adjust the glass and the text over the image.

Development and production builds generate luminance maps from the bundled JPEGs. After editing the photographs or the gradient renderer, run `npm --prefix panel run wallpapers` to regenerate the photographic and gradient frames and refresh the maps. [Gradient renderer](scripts/wallpaper-render/gradients.mjs)

## Build and package

```sh
npm --prefix panel run build
npm --prefix panel run package
```

The build writes web assets to `panel/dist/`. The package command also stages them and the device metadata in `firmware/overlay/package/openwrt-panel/`. [Firmware build guide](../docs/firmware.md)

## Source directories

| Directory | Purpose |
| --- | --- |
| `src/pages/` | Network, system, status, Docker and service pages |
| `src/lib/` | RPC client, configuration flows, device models and the simulator |
| `src/scene/` | Glass rendering, wallpaper selection, personal images and luminance sampling |
| `src/i18n/` | English and Simplified Chinese interface strings |
| `scripts/` | Wallpaper processing, LuCI form imports and package staging |

The option reference lists the upstream fields, UCI keys and visibility rules for each page. [English](luci-option-reference.md) · [简体中文](选项对照.md)
