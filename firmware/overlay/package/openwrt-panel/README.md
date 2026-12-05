# OpenWrt panel package

The `openwrt-panel` package installs the management Web interface, `rpcd` methods and ACLs, and service lifecycle helpers. It provides the main Web interface in place of `luci-base`. `openwrt-panel-dns` and `openwrt-panel-diskman` supply additional device features. The separate `openwrt-panel-plugin-ui` package supplies compatible native pages for selected plugins.

Use the [firmware build guide](../../../../docs/firmware.md) to prepare the package with production Web assets. The install script copies those assets to `/www` and installs the corresponding licenses under `/usr/share/licenses/openwrt-panel`.

| Path | Purpose |
| --- | --- |
| `files/panel.*` | Router-side RPC methods for configuration history, services, preferences, and system data |
| `files/openwrt-panel*.json` | RPC access control and operation definitions |
| `files/openwrt-panel-history*` | History storage, restore, and retention |
| `files/openwrt-panel-service*` | Service ownership, resource checks, and recovery |

An active router session can read or change settings according to its RPC permissions. Applying a configuration stages the change with a 90-second confirmation window. On a fresh installation, the history baseline is captured after first-boot configuration. The history store keeps up to 200 changes within its 2 MB storage budget.
