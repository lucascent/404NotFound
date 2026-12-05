include $(TOPDIR)/rules.mk

PKG_NAME:=p0f
PKG_VERSION:=3.09b
PKG_RELEASE:=1
PKG_SOURCE:=$(PKG_NAME)-$(PKG_VERSION).tgz
PKG_SOURCE_URL:=https://lcamtuf.coredump.cx/p0f3/releases/
PKG_HASH:=543b68638e739be5c3e818c3958c3b124ac0ccb8be62ba274b4241dbdec00e7f
PKG_LICENSE:=LGPL-2.1-only
PKG_LICENSE_FILES:=docs/COPYING

include $(INCLUDE_DIR)/package.mk

define Package/p0f
  SECTION:=net
  CATEGORY:=Network
  TITLE:=Passive operating system fingerprinting
  URL:=https://lcamtuf.coredump.cx/p0f3/
  DEPENDS:=+libpcap
endef

define Package/p0f/conffiles
/etc/p0f/p0f.fp
endef

# The upstream build.sh probes the build host. Use its Linux source list
# and pass the firmware toolchain and the installed fingerprint path directly.
define Build/Compile
	cd $(PKG_BUILD_DIR) && $(TARGET_CC) $(TARGET_CPPFLAGS) $(TARGET_CFLAGS) \
		-DVERSION='"$(PKG_VERSION)"' -DFP_FILE='"/etc/p0f/p0f.fp"' \
		p0f.c api.c process.c fp_tcp.c fp_mtu.c fp_http.c readfp.c \
		-o p0f $(TARGET_LDFLAGS) -lpcap
endef

define Package/p0f/install
	$(INSTALL_DIR) $(1)/usr/bin $(1)/etc/p0f $(1)/usr/share/licenses/p0f
	$(INSTALL_BIN) $(PKG_BUILD_DIR)/p0f $(1)/usr/bin/
	$(INSTALL_CONF) $(PKG_BUILD_DIR)/p0f.fp $(1)/etc/p0f/
	$(INSTALL_DATA) $(PKG_BUILD_DIR)/docs/COPYING $(1)/usr/share/licenses/p0f/
endef

$(eval $(call BuildPackage,p0f))
