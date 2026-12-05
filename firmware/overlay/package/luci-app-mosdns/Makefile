include $(TOPDIR)/rules.mk

PKG_NAME:=luci-app-mosdns
PKG_VERSION:=1.7.15
PKG_RELEASE:=2
PKG_SOURCE_VERSION:=a8a6caffe04167dbb17407a63463eb4ce7243873
PKG_SOURCE:=luci-app-mosdns-a8a6caff.tar.gz
PKG_SOURCE_URL:=https://codeload.github.com/sbwml/luci-app-mosdns/tar.gz/$(PKG_SOURCE_VERSION)?
PKG_HASH:=a4cf725a37c927f0d1ce563a29d70493d42279ff720d3b82587b43d579ab7879
PKG_BUILD_DIR:=$(BUILD_DIR)/luci-app-mosdns-$(PKG_SOURCE_VERSION)
PKG_BUILD_DEPENDS:=luci-base/host
PKG_LICENSE:=GPL-3.0-only
include $(INCLUDE_DIR)/package.mk

define Package/luci-app-mosdns
  SECTION:=net
  CATEGORY:=Network
  TITLE:=MosDNS management, rules, updates and statistics
  PKGARCH:=all
  DEPENDS:=+openwrt-panel-dns +openwrt-panel-plugin-ui +mosdns +geo2txt +v2ray-geoip +v2ray-geosite +uclient-fetch +ca-bundle +firewall4
endef

define Package/luci-app-mosdns/conffiles
/etc/config/mosdns
/etc/mosdns/config_custom.yaml
/etc/mosdns/rule/
/etc/mosdns/cache.dump
/etc/mosdns/stats.dump
endef

define Build/Compile
	po2lmo $(PKG_BUILD_DIR)/luci-app-mosdns/po/zh_Hans/mosdns.po $(PKG_BUILD_DIR)/mosdns.zh-cn.lmo
endef

define Package/luci-app-mosdns/install
	$(CP) $(PKG_BUILD_DIR)/luci-app-mosdns/root/. $(1)/
	$(INSTALL_DIR) $(1)/www $(1)/usr/lib/lua/luci/i18n $(1)/usr/share/licenses/$(PKG_NAME)
	$(CP) $(PKG_BUILD_DIR)/luci-app-mosdns/htdocs/. $(1)/www/
	$(INSTALL_DATA) $(PKG_BUILD_DIR)/mosdns.zh-cn.lmo $(1)/usr/lib/lua/luci/i18n/
	$(INSTALL_DATA) $(PKG_BUILD_DIR)/LICENSE $(1)/usr/share/licenses/$(PKG_NAME)/
endef

$(eval $(call BuildPackage,luci-app-mosdns))
