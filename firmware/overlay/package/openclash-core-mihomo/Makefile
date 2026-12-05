include $(TOPDIR)/rules.mk

PKG_NAME:=openclash-core-mihomo
PKG_VERSION:=1.19.34
PKG_RELEASE:=1
ifeq ($(CONFIG_aarch64),y)
  MIHOMO_ARCH:=arm64
  PKG_HASH:=daaf78a6240a282cdfd75bcbf98fe321f6bd52765cc29e79f344191198f0b50f
else
  MIHOMO_ARCH:=amd64-v1
  PKG_HASH:=0c07340a01408d033dda4088ea2a4c1e4d82aeed7b2f84f7c046e93b6ff3290c
endif
PKG_SOURCE:=mihomo-linux-$(MIHOMO_ARCH)-v$(PKG_VERSION).gz
PKG_SOURCE_URL:=https://github.com/MetaCubeX/mihomo/releases/download/v$(PKG_VERSION)
PKG_LICENSE:=GPL-3.0-only

include $(INCLUDE_DIR)/package.mk

define Package/openclash-core-mihomo
  SECTION:=net
  CATEGORY:=Network
  TITLE:=Mihomo core for OpenClash
  URL:=https://github.com/MetaCubeX/mihomo
  DEPENDS:=@(x86_64||aarch64)
endef

define Build/Prepare
	mkdir -p $(PKG_BUILD_DIR)
	gzip -dc $(DL_DIR)/$(PKG_SOURCE) > $(PKG_BUILD_DIR)/clash_meta
endef

define Build/Compile
endef

define Package/openclash-core-mihomo/install
	$(INSTALL_DIR) $(1)/etc/openclash/core
	$(INSTALL_BIN) $(PKG_BUILD_DIR)/clash_meta $(1)/etc/openclash/core/clash_meta
	$(INSTALL_DIR) $(1)/usr/share/licenses/openclash-core-mihomo
	$(INSTALL_DATA) ./LICENSE $(1)/usr/share/licenses/openclash-core-mihomo/
endef

$(eval $(call BuildPackage,openclash-core-mihomo))
