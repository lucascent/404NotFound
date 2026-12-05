include $(TOPDIR)/rules.mk
PKG_NAME:=luci-app-homeproxy
PKG_VERSION:=2026.10.02
PKG_RELEASE:=2
PKG_SOURCE_VERSION:=fadaa676104f59ff6ace480a780a258d846d0aec
PKG_SOURCE:=homeproxy-fadaa676.tar.gz
PKG_SOURCE_URL:=https://codeload.github.com/immortalwrt/homeproxy/tar.gz/$(PKG_SOURCE_VERSION)?
PKG_HASH:=d962713203498add1eaaee44a0f6db52c7d643cea75b3867757a1bb107424d79
PKG_BUILD_DIR:=$(BUILD_DIR)/homeproxy-$(PKG_SOURCE_VERSION)
PKG_BUILD_DEPENDS:=luci-base/host
PKG_LICENSE:=GPL-2.0-only
include $(INCLUDE_DIR)/package.mk

define Package/luci-app-homeproxy
  SECTION:=net
  CATEGORY:=Network
  TITLE:=HomeProxy with its complete management console
  PKGARCH:=all
  DEPENDS:=+openwrt-panel-dns +openwrt-panel-plugin-ui sing-box +ip-full +kmod-tun +firewall4 +kmod-nft-tproxy +ucode-mod-digest
endef

define Package/luci-app-homeproxy/conffiles
/etc/config/homeproxy
/etc/homeproxy/certs/
/etc/homeproxy/ruleset/
/etc/homeproxy/resources/direct_list.txt
/etc/homeproxy/resources/proxy_list.txt
endef

define Build/Compile
	po2lmo $(PKG_BUILD_DIR)/po/zh_Hans/homeproxy.po $(PKG_BUILD_DIR)/homeproxy.zh-cn.lmo
endef

define Package/luci-app-homeproxy/install
	sh $(CURDIR)/install.sh "$(PKG_BUILD_DIR)" "$(1)"
endef

define Package/luci-app-homeproxy/postinst
#!/bin/sh
[ -n "$$IPKG_INSTROOT" ] || /etc/init.d/rpcd reload
exit 0
endef

$(eval $(call BuildPackage,luci-app-homeproxy))
