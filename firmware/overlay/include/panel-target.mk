# Both supported targets ship the same panel and the full DHCP/DNS provider.
DEFAULT_PACKAGES.router := $(filter-out dnsmasq,$(DEFAULT_PACKAGES.router)) dnsmasq-full
DEFAULT_PACKAGES += $(shell awk -F'|' 'NF == 3 && $$1 ~ /^[a-z0-9]/ { print $$2 }' $(INCLUDE_DIR)/panel-preload.tsv)
