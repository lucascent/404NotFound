include $(TOPDIR)/rules.mk

PKG_NAME:=luci-app-turboacc
PKG_VERSION:=2026.11.05
PKG_RELEASE:=2
PKG_SOURCE_VERSION:=ae412f5dffb2199bdd6c0a02a7bcba31ae0e544e
PKG_SOURCE:=turboacc-ae412f5d.tar.gz
PKG_SOURCE_URL:=https://codeload.github.com/mufeng05/turboacc/tar.gz/$(PKG_SOURCE_VERSION)?
PKG_HASH:=99b709cad87cf65e26d3e9290bc07d3657024e88d91992a6a46abc251171a845
PKG_BUILD_DIR:=$(BUILD_DIR)/turboacc-$(PKG_SOURCE_VERSION)
PKG_BUILD_DEPENDS:=luci-base/host
PKG_LICENSE:=GPL-3.0-only
include $(INCLUDE_DIR)/package.mk

define Package/luci-app-turboacc
  SECTION:=net
  CATEGORY:=Network
  TITLE:=Turbo ACC for firewall4
  PKGARCH:=all
  DEPENDS:=+openwrt-panel-plugin-ui +firewall4 +kmod-nft-offload +kmod-nft-fullcone +kmod-tcp-bbr
endef

define Package/luci-app-turboacc/conffiles
/etc/config/turboacc
endef

define Build/Compile
	po2lmo $(PKG_BUILD_DIR)/custom/luci-app-turboacc/po/zh_Hans/turboacc.po $(PKG_BUILD_DIR)/turboacc.zh-cn.lmo
endef

define Package/luci-app-turboacc/install
	$(CP) $(PKG_BUILD_DIR)/custom/luci-app-turboacc/root/. $(1)/
	$(INSTALL_DIR) $(1)/www $(1)/etc/config $(1)/usr/share/luci/menu.d $(1)/usr/lib/lua/luci/i18n $(1)/usr/share/licenses/$(PKG_NAME)
	$(CP) $(PKG_BUILD_DIR)/custom/luci-app-turboacc/htdocs/. $(1)/www/
	$(INSTALL_CONF) ./files/turboacc.config $(1)/etc/config/turboacc
	$(INSTALL_DATA) ./files/menu.json $(1)/usr/share/luci/menu.d/luci-app-turboacc.json
	$(INSTALL_DATA) $(PKG_BUILD_DIR)/turboacc.zh-cn.lmo $(1)/usr/lib/lua/luci/i18n/
	$(INSTALL_DATA) $(PKG_BUILD_DIR)/LICENSE $(1)/usr/share/licenses/$(PKG_NAME)/
endef

$(eval $(call BuildPackage,luci-app-turboacc))
