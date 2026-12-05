# Third-party notices

## OpenWrt and device software

The firmware patches and overlay target [OpenWrt v25.12.6](https://github.com/openwrt/openwrt/releases/tag/v25.12.6). OpenWrt's GPL-2.0 text is in [firmware/COPYING](firmware/COPYING). Per-file notices and the upstream `LICENSES/` directory are part of the upstream source tree.

The OpenWrt package recipes carry the licenses, copyright notices, versions, and source locations for the device software. The [preinstall catalog](firmware/overlay/include/panel-preload.tsv) lists the selected components. The [download records](firmware/sources.tsv) record upstream archive URLs and SHA-256 values. Suricata's release signature can be checked with the [OISF public key](firmware/keys/OISF.pub).

## Web panel

The LuCI option imports and compatibility components retain their Apache-2.0 terms. [Apache-2.0 license text](firmware/overlay/package/openwrt-panel/files/licenses/Apache-2.0.txt)

The front-end runtime also incorporates React, React DOM, `@noble/hashes`, and `yaml`. Their respective notices are installed by the panel package. [Bundled license texts](firmware/overlay/package/openwrt-panel/files/licenses/)

The five built-in wallpapers are original artwork by Haosheng. Red Leaves and Ginkgo are photographs. Prism and Blue Wave are generated from the gradient renderer. Plain is a warm grey. The original panel and wallpapers use Apache-2.0. [Full-resolution artwork](design-assets/wallpapers/) · [Gradient renderer](panel/scripts/wallpaper-render/gradients.mjs) · [License](LICENSE)
