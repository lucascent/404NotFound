# SPDX-License-Identifier: GPL-2.0-only
# Copyright (c) 2018 Chion Tang <tech@chionlab.moe>
# Copyright (c) 2019-2022 GitHub/llccd Twitter/@gNodeB
# Copyright (c) 2022 Syrone Wong <wong.syrone@gmail.com>

include $(TOPDIR)/rules.mk

PKG_NAME:=fullconenat-nft
PKG_RELEASE:=4

PKG_VERSION:=2023.05.17~07d93b62
PKG_SOURCE_VERSION:=07d93b626ce5ea885cd16f9ab07fac3213c355d9
PKG_SOURCE:=nft-fullcone-07d93b62.tar.gz
PKG_SOURCE_URL:=https://codeload.github.com/fullcone-nat-nftables/nft-fullcone/tar.gz/$(PKG_SOURCE_VERSION)?
PKG_HASH:=1d1c5d1d6fe32e38057ddf8127df7bba5269a1dcf982b109dfa21a23d57b03a5
PKG_BUILD_DIR=$(KERNEL_BUILD_DIR)/nft-fullcone-$(PKG_SOURCE_VERSION)

PKG_MAINTAINER:=Syrone Wong <wong.syrone@gmail.com>

include $(INCLUDE_DIR)/kernel.mk
include $(INCLUDE_DIR)/package.mk

define KernelPackage/nft-fullcone
  SUBMENU:=Netfilter Extensions
  DEPENDS:=+kmod-nft-nat
  TITLE:=Netfilter nf_tables fullcone support
  FILES:= $(PKG_BUILD_DIR)/src/nft_fullcone.ko
  KCONFIG:= \
    CONFIG_NF_CONNTRACK_EVENTS=y \
    CONFIG_NF_CONNTRACK_CHAIN_EVENTS=y
  AUTOLOAD:=$(call AutoProbe,nft_fullcone)
endef

define KernelPackage/nft-fullcone/Description
  nftables fullcone expression kernel module
endef

define Build/Compile
	+$(KERNEL_MAKE) M="$(PKG_BUILD_DIR)/src" modules
endef

$(eval $(call KernelPackage,nft-fullcone))
