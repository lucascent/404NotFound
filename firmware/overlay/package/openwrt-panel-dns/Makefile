include $(TOPDIR)/rules.mk

PKG_NAME:=openwrt-panel-dns
PKG_VERSION:=1.0.0
PKG_RELEASE:=3
PKG_LICENSE:=Apache-2.0

include $(INCLUDE_DIR)/package.mk

define Package/openwrt-panel-dns
  SECTION:=net
  CATEGORY:=Network
  TITLE:=Per-instance DNS configuration for managed OpenWrt services
  PKGARCH:=all
  DEPENDS:=+ucode +ucode-mod-fs +ucode-mod-uci +ucode-mod-socket +ucode-mod-ubus
endef

define Build/Prepare
	mkdir -p $(PKG_BUILD_DIR)
endef

define Build/Compile
endef

define Package/openwrt-panel-dns/install
	$(INSTALL_DIR) $(1)/usr/libexec $(1)/usr/share/openwrt-panel $(1)/etc/init.d
	$(INSTALL_BIN) $(CURDIR)/files/openwrt-panel-dns $(1)/usr/libexec/openwrt-panel-dns
	$(INSTALL_DATA) $(CURDIR)/files/dns-plan.uc $(1)/usr/share/openwrt-panel/dns-plan.uc
	$(INSTALL_BIN) $(CURDIR)/files/dns-reconcile.init $(1)/etc/init.d/openwrt-panel-dns
endef

$(eval $(call BuildPackage,openwrt-panel-dns))
