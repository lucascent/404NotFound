include $(TOPDIR)/rules.mk
PKG_NAME:=luci-app-openclash
PKG_VERSION:=0.48.002
PKG_RELEASE:=2
PKG_SOURCE:=openclash-$(PKG_VERSION).tar.gz
PKG_SOURCE_URL:=https://codeload.github.com/vernesong/OpenClash/tar.gz/refs/tags/v$(PKG_VERSION)?
PKG_HASH:=40f07c590ff306c14e3f7d2a0583296f25926b4b9506b332410323a76459fb13
PKG_BUILD_DIR:=$(BUILD_DIR)/OpenClash-$(PKG_VERSION)
PKG_BUILD_DEPENDS:=luci-base/host
PKG_LICENSE:=MIT
include $(INCLUDE_DIR)/package.mk

define Package/luci-app-openclash
  SECTION:=net
  CATEGORY:=Network
  TITLE:=OpenClash with its complete management console
  PKGARCH:=all
  DEPENDS:=+openwrt-panel-dns +openwrt-panel-plugin-ui +dnsmasq-full +bash +curl +ca-bundle +ip-full +ruby +ruby-yaml +kmod-tun +unzip +kmod-inet-diag +firewall4 +kmod-nft-tproxy
endef

define Package/luci-app-openclash/conffiles
/etc/config/openclash
/etc/openclash/custom/
/etc/openclash/config/
endef

define Build/Compile
	po2lmo $(PKG_BUILD_DIR)/luci-app-openclash/po/zh-cn/openclash.zh-cn.po $(PKG_BUILD_DIR)/openclash.zh-cn.lmo
endef

define Package/luci-app-openclash/install
	sh $(CURDIR)/install.sh "$(PKG_BUILD_DIR)" "$(1)" "$(PKG_VERSION)"
endef

define Package/luci-app-openclash/postinst
#!/bin/sh
[ -n "$$IPKG_INSTROOT" ] || /etc/init.d/rpcd reload
exit 0
endef

define Package/luci-app-openclash/preinst
#!/bin/sh
# The upstream defaults script restores the previous configuration from this backup.
[ -z "$$IPKG_INSTROOT" ] && [ -f /etc/config/openclash ] && [ ! -e /tmp/openclash.bak ] || exit 0
cp -p /etc/config/openclash /tmp/openclash.bak || exit 1
[ ! -d /etc/openclash ] || cp -Rp /etc/openclash /tmp/openclash || exit 1
[ ! -d /usr/share/openclash/ui ] || cp -Rp /usr/share/openclash/ui /tmp/openclash_ui || exit 1
[ ! -d /www/luci-static/resources/openclash/pac ] || cp -Rp /www/luci-static/resources/openclash/pac /tmp/pac
endef

$(eval $(call BuildPackage,luci-app-openclash))
