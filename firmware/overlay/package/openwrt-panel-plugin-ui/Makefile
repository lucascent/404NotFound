include $(TOPDIR)/rules.mk

PKG_NAME:=openwrt-panel-plugin-ui
PKG_VERSION:=1.0
PKG_RELEASE:=3
PKG_LICENSE:=Apache-2.0
PKG_BUILD_DEPENDS:=luci-base/host
LUCI_FEED:=$(TOPDIR)/feeds/luci
include $(INCLUDE_DIR)/package.mk

define Package/openwrt-panel-plugin-ui
  SECTION:=admin
  CATEGORY:=Administration
  TITLE:=Upstream plugin forms for the OpenWrt panel
  DEPENDS:=+openwrt-panel +rpcd-mod-luci +rpcd-mod-ucode +ucode-mod-lua +ucode-mod-html +ucode-mod-log +ucode-mod-uci +ucode-mod-ubus +ucode-mod-math +liblucihttp-ucode +luci-lib-base +libubus-lua +libuci-lua
  CONFLICTS:=luci-base luci-compat luci-lua-runtime luci-theme-bootstrap
endef

define Build/Prepare
	mkdir -p $(PKG_BUILD_DIR)
	$(CP) $(LUCI_FEED)/modules/luci-base/src $(PKG_BUILD_DIR)/base
	$(CP) $(LUCI_FEED)/modules/luci-lua-runtime/src $(PKG_BUILD_DIR)/lua
endef

define Build/Compile
	$(foreach src,base lua,$(MAKE) -C $(PKG_BUILD_DIR)/$(src) $(TARGET_CONFIGURE_OPTS) CPPFLAGS="$(TARGET_CPPFLAGS)" CFLAGS="$(TARGET_CFLAGS)" LDFLAGS="$(TARGET_LDFLAGS)" FPIC="$(FPIC)" LUCI_VERSION=75a306df LUCI_GITBRANCH=OpenWrt-25.12 compile && ) true
	po2lmo $(LUCI_FEED)/modules/luci-base/po/zh_Hans/base.po $(PKG_BUILD_DIR)/base.zh-cn.lmo
endef

define Package/openwrt-panel-plugin-ui/install
	sh $(CURDIR)/install.sh "$(LUCI_FEED)" "$(PKG_BUILD_DIR)" "$(CURDIR)/files" "$(1)"
endef

define Package/openwrt-panel-plugin-ui/postinst
#!/bin/sh
[ -n "$$IPKG_INSTROOT" ] || /etc/init.d/rpcd reload
exit 0
endef

$(eval $(call BuildPackage,openwrt-panel-plugin-ui))
