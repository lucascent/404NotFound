include $(TOPDIR)/rules.mk

PKG_NAME:=suricata
PKG_VERSION:=8.0.8
PKG_RELEASE:=1
PKG_SOURCE:=$(PKG_NAME)-$(PKG_VERSION).tar.gz
PKG_SOURCE_URL:=https://www.openinfosecfoundation.org/download/
PKG_HASH:=bb56bbaeb4da81b4c90e61148f93b789ea924412207388bc9cba0a7ac6a24a8f
PKG_LICENSE:=GPL-2.0-only
PKG_LICENSE_FILES:=LICENSE
PKG_BUILD_PARALLEL:=1
PKG_BUILD_DEPENDS:=rust/host

include $(INCLUDE_DIR)/package.mk
include $(TOPDIR)/feeds/packages/lang/rust/rust-values.mk

define Package/suricata
  SECTION:=net
  CATEGORY:=Network
  TITLE:=Suricata network intrusion detection engine and rule manager
  URL:=https://suricata.io/
  DEPENDS:=@(x86_64||aarch64) +libpcap +libyaml +jansson +libpcre2 +zlib +liblz4 +libcap-ng
  DEPENDS+=+libnetfilter-queue +libnfnetlink +libmnl +kmod-nft-queue +libgcc
  DEPENDS+=+python3 +python3-yaml +ca-bundle
endef

define Package/suricata/conffiles
/etc/suricata/suricata.yaml
/etc/suricata/update.yaml
/etc/suricata/classification.config
/etc/suricata/reference.config
/etc/suricata/threshold.config
/etc/suricata/rules/local.rules
/etc/suricata/rules/suricata.rules
endef

# Upstream uses --host for both Autoconf and Cargo. Use Rust's musl target
# triple and the OpenWrt target linker for its Rust library and socket client.
CONFIGURE_ARGS += \
	--host=$(RUSTC_TARGET_ARCH) \
	--enable-nfqueue --enable-af-packet --enable-unix-socket \
	--disable-nflog --disable-af-xdp --disable-ebpf --disable-hwloc \
	--disable-libmagic --disable-hiredis --disable-geoip --disable-ndpi \
	--disable-gccmarch-native --disable-python --disable-suricata-update \
	--with-libnet-includes=$(STAGING_DIR)/usr/include

# The release tarball includes the C bindings and the complete Rust vendor tree.
CONFIGURE_VARS += $(CARGO_PKG_CONFIG_VARS) CARGO_NET_OFFLINE=true \
	ac_cv_path_CBINDGEN=no ac_cv_lib_net_libnet_write=no \
	ac_cv_lib_unwind_unw_backtrace=no with_pkgconfig_libhs=no ac_cv_lib_hs_hs_compile=no
MAKE_VARS += $(CARGO_PKG_CONFIG_VARS) CARGO_NET_OFFLINE=true

define Package/suricata/install
	sh ./install.sh "$(PKG_BUILD_DIR)" \
		"$(PKG_BUILD_DIR)/rust/target/$(RUSTC_TARGET_ARCH)/release" "$(1)"
endef

$(eval $(call BuildPackage,suricata))
