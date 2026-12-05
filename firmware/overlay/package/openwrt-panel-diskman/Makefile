include $(TOPDIR)/rules.mk

PKG_NAME:=openwrt-panel-diskman
PKG_VERSION:=1.0.0
PKG_RELEASE:=4
PKGARCH:=all
PKG_LICENSE:=GPL-3.0-or-later
PKG_LICENSE_FILES:=COPYING

include $(INCLUDE_DIR)/package.mk

define Package/openwrt-panel-diskman
  SECTION:=admin
  CATEGORY:=Administration
  TITLE:=sbwml DiskMan RPC for the OpenWrt panel
  URL:=https://github.com/sbwml/luci-app-diskman
  DEPENDS:=+rpcd-mod-ucode +ucode +ucode-mod-fs +block-mount +parted +smartmontools +wipefs
  DEPENDS+=+btrfs-progs +dosfstools +e2fsprogs +exfat-fsck +exfat-mkfs +f2fs-tools +swap-utils +xfs-mkfs +ntfs-3g-utils
  DEPENDS+=+kmod-fs-ext4 +kmod-fs-exfat +kmod-fs-f2fs +kmod-fs-vfat +kmod-fs-xfs +kmod-fs-ntfs3
  CONFLICTS:=luci-app-diskman
endef

define Build/Prepare
	mkdir -p $(PKG_BUILD_DIR)
	$(CP) $(CURDIR)/COPYING $(PKG_BUILD_DIR)/
endef

define Build/Compile
endef

define Package/openwrt-panel-diskman/install
	$(INSTALL_DIR) $(1)/usr/share/rpcd/ucode $(1)/usr/share/licenses/$(PKG_NAME)
	$(INSTALL_DATA) $(CURDIR)/files/luci.diskman $(1)/usr/share/rpcd/ucode/luci.diskman
	$(INSTALL_DATA) $(CURDIR)/COPYING $(1)/usr/share/licenses/$(PKG_NAME)/COPYING
endef

define Package/openwrt-panel-diskman/postinst
#!/bin/sh
[ -n "$$IPKG_INSTROOT" ] || /etc/init.d/rpcd reload
exit 0
endef

$(eval $(call BuildPackage,openwrt-panel-diskman))
