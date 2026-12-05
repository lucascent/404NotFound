include $(TOPDIR)/rules.mk

PKG_NAME:=openwrt-panel
PKG_VERSION:=1.0.0
PKG_RELEASE:=21
PKG_LICENSE:=Apache-2.0 AND MIT AND ISC

include $(INCLUDE_DIR)/package.mk

define Package/openwrt-panel
  SECTION:=admin
  CATEGORY:=Administration
  TITLE:=OpenWrt management panel
  PKGARCH:=all
  DEFAULT:=y
  DEPENDS:=+uhttpd +uhttpd-mod-ubus +rpcd +rpcd-mod-file +rpcd-mod-rpcsys +rpcd-mod-iwinfo +cgi-io +ucode +ucode-mod-fs +ucode-mod-uci +ucode-mod-ubus +ucode-mod-digest +ucode-mod-zlib +flock
  DEPENDS+=+ucode-mod-lua +luci-lib-nixio
  DEPENDS+=+PACKAGE_flent:python3-multiprocessing +PACKAGE_flent:python3-decimal +PACKAGE_flent:python3-codecs
  DEPENDS+=+TARGET_x86_64:mtr-json +TARGET_armsr_armv8:mtr-json
  DEPENDS+=+openwrt-panel-diskman +openwrt-panel-dns
  CONFLICTS:=luci-base
  # The 25.12 APK recipe reads conflicts from the runtime dependency list.
  ifeq ($(CONFIG_USE_APK)$(DUMP),y)
    DEPENDS+=$$(addprefix !,$$(CONFLICTS))
  endif
endef

define Package/openwrt-panel/description
  Standalone web interface for OpenWrt status, system, network and plugin administration.
endef

define Build/Prepare
	mkdir -p $(PKG_BUILD_DIR)
	test -s $(CURDIR)/www/index.html
endef

define Build/Compile
endef

define Package/openwrt-panel/install
	sh $(CURDIR)/install.sh "$(CURDIR)" "$(1)"
	test -x "$(1)/usr/libexec/rpcd/panel.overview"
	test -x "$(1)/usr/libexec/rpcd/panel.prefs"
endef

define Package/openwrt-panel/postinst
#!/bin/sh
if [ -z "$$IPKG_INSTROOT" ]; then
  /etc/init.d/openwrt-panel-service-recovery enable
  /etc/init.d/openwrt-panel-history enable
  /etc/init.d/openwrt-panel-history start
  /etc/init.d/rpcd reload
fi
exit 0
endef

$(eval $(call BuildPackage,openwrt-panel))
