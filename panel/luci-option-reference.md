# Panel and LuCI option reference

[简体中文](选项对照.md)

The firmware pins LuCI at commit `75a306df`. The static field catalog contains 646 declarations extracted from 49 groups of forms, including control types, upstream defaults where supplied, validation rules, conditions, and Simplified Chinese strings. Some upstream views share declarations, so the count includes fields with the same name in different views. Device capabilities and the current UCI configuration supply dynamic options. [Pinned LuCI source](https://github.com/openwrt/luci/tree/75a306df84a020c57a631ef5b4c02ace56d93387) · [Field catalog](src/data/form-options.json) · [Field adapter](src/lib/formSchema.js)

## Status and system operations

| Page | Data sources and upstream behavior |
| --- | --- |
| Overview, Routing table | The panel reads system information, cumulative interface traffic, leases, wireless clients, and ARP data from the device. The routing page uses command output or kernel tables depending on whether `ip` supports JSON output. |
| Firewall status, Logs, Processes | Firewall status reads tables, chains, jumps, and counters in JSON from `nft`. Logs come from `logd` or `logread`, and from `dmesg`. The process page uses BusyBox `top` and passes each argument to `kill` separately. |
| Real-time graphs, Channel analysis | The browser samples every two seconds and keeps up to 90 points. Channel graphs use scan results, signal strength, channels, and channel widths. Wireless and switch data require the corresponding hardware. |
| Diagnostics | Ping, Traceroute, and Nslookup are available according to the address family and installed tools. When `arp-scan` is installed, the panel supports selecting an interface. |
| System | Clock, hostname, description, notes, timezone, logging, NTP, and supported zram settings. |
| Administration | Password changes call `rpc-sys` directly. SSH keys display their type, bit length, and fingerprint. Importing or removing a key updates `authorized_keys`. Software repositories use APK public keys. |
| Packages | The panel reads the installed APK package database and available repositories. It simulates transactions before installing, upgrading, or removing packages. Large package lists are paginated through `cgi-download`. |
| Startup, Scheduled tasks | The panel uses `rc.list`, `rc.init`, `rc.local`, and root’s crontab. It checks file contents before and after editing and restarts `cron` after saving scheduled tasks. |
| Backup and upgrade, Restart | The panel uses `cgi-backup` and `cgi-upload` and reads the backup listing with `tar`. After a firmware upload, it checks the digest, device validation result, and `sysupgrade` test before asking for confirmation to flash. After a restart, it checks the device’s boot time or whether the previous session has expired. |

## Form fields

The tables list the editable fields for each configuration section. Names containing `$` are internal to the editor and are converted to the corresponding UCI values when saved. At runtime, device detection and the network pages determine available values and field dependencies. [Network pages](src/pages/network)

### 6.8 Network interfaces and devices

| Configuration section | Fields |
| --- | --- |
| `interface.interface` | `proto`, `disabled`, `auto`, `defaultroute`, `peerdns`, `dns`, `dns_metric`, `metric`, `multipath`, `ip4table`, `ip6table`, `sourcefilter`, `delegate`, `ip6assign`, `ip6hint`, `ip6class`, `ip6ifaceid`, `ip6weight`, `force_link`, `device` |
| `interface.dhcp` | `ignore`, `dynamicdhcp`, `leasetime`, `force`, `dhcp_option`, `dhcp_option_force`, `dhcpv4`, `ipv6_only_preferred`, `start`, `limit`, `netmask`, `master`, `ra`, `ra_default`, `ra_slaac`, `ra_preference`, `ra_flags`, `ra_pref64`, `ra_maxinterval`, `ra_mininterval`, `ra_reachabletime`, `ra_retranstime`, `ra_lifetime`, `ra_mtu`, `ra_hoplimit`, `max_preferred_lifetime`, `max_valid_lifetime`, `dhcpv6`, `dhcpv6_pd`, `dhcpv6_pd_min_len`, `dns`, `dns_service`, `dnr`, `domain`, `ntp`, `ndp`, `ndproxy_routing`, `ndproxy_slave`, `dhcpv6_pd_preferred` |
| `interface.globals` | `ula_prefix`, `dhcp_default_duid`, `multipath`, `tcp_l3mdev`, `udp_l3mdev`, `packet_steering`, `steering_flows` |
| `interface.dsl` | `annex`, `tone`, `xfer_mode`, `line_mode`, `ds_snr_offset`, `firmware` |
| `interface.atm-bridge` | `vci`, `vpi`, `encaps`, `atmdev`, `unit`, `payload` |
| `device.device` | `type`, `ifname`, `vid`, `mode`, `ingress_qos_mapping`, `egress_qos_mapping`, `policy`, `all_ports_active`, `primary`, `xmit_hash_policy`, `ad_actor_system`, `ad_actor_sys_prio`, `ad_select`, `lacp_rate`, `min_links`, `packets_per_slave`, `lp_interval`, `dynamic_lb`, `resend_igmp`, `num_peer_notif`, `primary_reselect`, `failover_mac`, `monitor_mode`, `monitor_interval`, `arp_target`, `arp_all_targets`, `arp_validate`, `use_carrier`, `updelay`, `downdelay`, `table`, `bridge_empty`, `priority`, `ageing_time`, `stp`, `hello_time`, `forward_delay`, `max_age`, `igmp_snooping`, `hash_max`, `multicast_querier`, `robustness`, `query_interval`, `query_response_interval`, `last_member_interval`, `mtu`, `macaddr`, `peer_name`, `peer_macaddr`, `txqueuelen`, `pse`, `pse_podl`, `pse_power_limit`, `pse_priority`, `promisc`, `rpfilter`, `acceptlocal`, `sendredirects`, `arp_accept`, `drop_gratuitous_arp`, `neighreachabletime`, `neighgcstaletime`, `neighlocktime`, `ipv6`, `ip6segmentrouting`, `drop_unsolicited_na`, `mtu6`, `dadtransmits`, `multicast`, `igmpversion`, `mldversion`, `learning`, `unicast_flood`, `isolate`, `multicast_router`, `multicast_to_unicast`, `multicast_fast_leave`, `drop_v4_unicast_in_l2_multicast`, `drop_v6_unicast_in_l2_multicast`, `vlan_filtering`, `name`, `ports` |
| `device.bridge-vlan` | `vlan`, `local` |
| `protocol.static` | `ipaddr`, `netmask`, `gateway`, `broadcast`, `ip6addr`, `ip6gw`, `ip6prefix` |
| `protocol.dhcp` | `hostname`, `broadcast`, `sendclientid`, `clientid`, `vendorid` |
| `protocol.dhcpv6` | `reqaddress`, `reqprefix`, `extendprefix`, `norelease`, `sendclientid`, `clientid` |
| `protocol.ppp` | `device`, `username`, `password`, `ipv6`, `reqprefix`, `norelease`, `demand`, `mtu` |
| `protocol.pppoe` | `username`, `password`, `ac`, `ac_mac`, `service`, `ipv6`, `reqprefix`, `norelease`, `host_uniq`, `demand`, `mtu`, `keepalive`, `keepalive_adaptive` |

### 6.9 Wireless

| Configuration section | Fields |
| --- | --- |
| `radio.wifi-device` | `legacy_rates`, `txpower`, `country`, `cell_density`, `distance`, `frag`, `rts`, `noscan`, `beacon_int`, `rxldpc`, `ldpc`, `band`, `channel`, `htmode` |
| `radio.wifi-iface` | `mode`, `mesh_id`, `mesh_fwding`, `mesh_rssi_threshold`, `ssid`, `bssid`, `network`, `macfilter`, `maclist`, `hidden`, `wmm`, `multicast_to_unicast_all`, `isolate`, `bridge_isolate`, `ifname`, `macaddr`, `short_preamble`, `dtim_period`, `wpa_group_rekey`, `skip_inactivity_poll`, `max_inactivity`, `max_listen_interval`, `disassoc_low_ack`, `encryption`, `cipher`, `ecc`, `ppsk`, `auth_server`, `auth_port`, `auth_secret`, `acct_server`, `acct_port`, `acct_secret`, `radius_auth_req_attr`, `radius_acct_req_attr`, `dynamic_vlan`, `per_sta_vif`, `vlan_naming`, `vlan_tagged_interface`, `vlan_bridge`, `dae_client`, `dae_port`, `dae_secret`, `rsn_preauth`, `ieee80211r`, `nasid`, `mobility_domain`, `reassociation_deadline`, `ft_over_ds`, `ft_psk_generate_local`, `r0_key_lifetime`, `r1_key_holder`, `pmk_r1_push`, `r0kh`, `r1kh`, `ieee80211k`, `rrm_neighbor_report`, `rrm_beacon_report`, `time_advertisement`, `time_zone`, `wnm_sleep_mode`, `wnm_sleep_mode_no_keys`, `bss_transition`, `proxy_arp`, `eap_type`, `ca_cert_usesystem`, `ca_cert`, `subject_match`, `altsubject_match`, `domain_match`, `domain_suffix_match`, `client_cert`, `private_key`, `private_key_passwd`, `auth`, `ca_cert2_usesystem`, `ca_cert2`, `subject_match2`, `altsubject_match2`, `domain_match2`, `domain_suffix_match2`, `client_cert2`, `private_key2`, `private_key2_passwd`, `identity`, `anonymous_identity`, `password`, `ieee80211w`, `ieee80211w_max_timeout`, `ieee80211w_retry_timeout`, `ocv`, `wpa_disable_eapol_key_retries`, `gcmp256`, `sae_ext_key`, `transition_disable`, `wps_pushbutton`, `key`, `$slot`, `key1`, `key2`, `key3`, `key4` |

### 6.10 Legacy switches

| Configuration section | Fields |
| --- | --- |
| `sw.switch` | `enable_mirror_rx`, `enable_mirror_tx`, `mirror_source_port`, `mirror_monitor_port`, `enable_vlan` |
| `sw.switch_vlan` | `description` |

### 6.11 Static and policy routing

| Configuration section | Fields |
| --- | --- |
| `routing.route` | `interface`, `type`, `target`, `gateway`, `metric`, `mtu`, `table`, `source`, `onlink`, `disabled` |
| `routing.rule` | `priority`, `action`, `in`, `src`, `ipproto`, `out`, `dest`, `lookup`, `goto`, `mark`, `sport`, `dport`, `tos`, `uidrange`, `suppress_prefixlength`, `invert`, `disabled` |
| `routing.route6` | `interface`, `type`, `target`, `gateway`, `metric`, `mtu`, `table`, `source`, `onlink`, `disabled` |
| `routing.rule6` | `priority`, `action`, `in`, `src`, `ipproto`, `out`, `dest`, `lookup`, `goto`, `mark`, `sport`, `dport`, `tos`, `uidrange`, `suppress_prefixlength`, `invert`, `disabled` |

### 6.12 DHCP

| Configuration section | Fields |
| --- | --- |
| `dhcp.dnsmasq` | `authoritative`, `domain`, `sequential_ip`, `dhcpleasemax`, `address_as_local`, `nonwildcard`, `interface`, `listen_address`, `notinterface`, `logdhcp`, `logfacility`, `quietdhcp`, `readethers`, `leasefile`, `enable_tftp`, `tftp_root`, `dhcp_boot` |
| `dhcp.relay` | `local_addr`, `server_addr`, `interface` |
| `dhcp.boot` | `filename`, `servername`, `serveraddress`, `dhcp_option`, `networkid`, `force`, `instance` |
| `dhcp.tag` | `dhcp_option`, `force` |
| `dhcp.match` | `match`, `networkid`, `force` |
| `dhcp.vendorclass` | `vendorclass`, `networkid`, `force` |
| `dhcp.userclass` | `userclass`, `networkid`, `force` |
| `dhcp.odhcpd` | `maindhcp`, `leasefile`, `leasetrigger`, `hostsdir`, `piodir`, `loglevel` |
| `dhcp.boot6` | `url`, `arch` |
| `dhcp.host` | `name`, `mac`, `ip`, `leasetime`, `duid`, `hostid`, `tag`, `match_tag`, `instance`, `broadcast`, `dns` |

### 6.13 DNS

| Configuration section | Fields |
| --- | --- |
| `dns.dnsmasq` | `local`, `domain`, `expandhosts`, `address`, `allservers`, `cache_rr`, `nonwildcard`, `interface`, `listen_address`, `notinterface`, `port`, `queryport`, `minport`, `maxport`, `dnssec`, `dnsseccheckunsigned`, `domainneeded`, `rebind_protection`, `rebind_localhost`, `rebind_domain`, `localservice`, `boguspriv`, `filterwin2k`, `filter_aaaa`, `filter_a`, `filter_rr`, `localise_queries`, `nonegcache`, `bogusnxdomain`, `server`, `serversfile`, `addmac`, `stripmac`, `addsubnet`, `stripsubnet`, `ednspacket_max`, `dnsforwardmax`, `cachesize`, `min_cache_ttl`, `max_cache_ttl`, `logqueries`, `logfacility`, `noresolv`, `resolvfile`, `strictorder`, `ignore_hosts_dir`, `nohosts`, `addnhosts` |
| `dns.srvhost` | `srv`, `target`, `port`, `class`, `weight` |
| `dns.mxhost` | `domain`, `relay`, `pref` |
| `dns.cname` | `cname`, `target` |
| `dns.domain` | `name`, `ip` |
| `dns.dnsrr` | `rrname`, `rrnumber`, `$text`, `$priority`, `$target`, `$params` |
| `dns.ipset` | `name`, `domain`, `table`, `table_family` |
| `dns.hostrecord` | `name`, `ip` |

### 6.15 Firewall

| Configuration section | Fields |
| --- | --- |
| `firewall.defaults` | `synflood_protect`, `drop_invalid`, `input`, `output`, `forward`, `flow_offloading`, `flow_offloading_hw` |
| `firewall.zone` | `name`, `input`, `output`, `forward`, `masq`, `mtu_fix`, `network`, `device`, `subnet`, `masq6`, `family`, `masq_src`, `masq_dest`, `masq_allow_invalid`, `auto_helper`, `helper`, `log`, `log_limit` |
| `firewall.redirect` | `name`, `family`, `enabled`, `proto`, `src`, `ipset`, `src_mac`, `src_ip`, `src_port`, `src_dip`, `src_dport`, `dest`, `dest_ip`, `dest_port`, `reflection`, `reflection_src`, `reflection_zone`, `helper`, `log`, `log_limit`, `mark`, `limit`, `limit_burst` |
| `firewall.rule` | `name`, `enabled`, `direction`, `device`, `family`, `proto`, `icmp_type`, `src`, `ipset`, `src_mac`, `src_ip`, `src_port`, `dest`, `dest_ip`, `dest_port`, `target`, `set_helper`, `helper`, `log`, `log_limit`, `weekdays`, `monthdays`, `start_time`, `stop_time`, `start_date`, `stop_date`, `utc_time`, `mark`, `limit`, `limit_burst`, `set_mark`, `set_xmark`, `set_dscp`, `dscp` |
| `firewall.nat` | `name`, `enabled`, `family`, `proto`, `src`, `src_ip`, `src_port`, `dest_ip`, `dest_port`, `target`, `snat_ip`, `snat_port`, `ipset`, `device`, `log`, `weekdays`, `monthdays`, `start_time`, `stop_time`, `start_date`, `stop_date`, `utc_time`, `mark`, `limit`, `limit_burst` |
| `firewall.ipset` | `name`, `comment`, `family`, `match`, `entry`, `maxelem`, `external`, `storage`, `iprange`, `portrange`, `netmask`, `hashsize`, `loadfile`, `timeout`, `counters`, `enabled` |

### 6.17 Administration

| Configuration section | Fields |
| --- | --- |
| `uhttpd.uhttpd` | `redirect_https`, `listen_http`, `listen_https` |
| `dropbear.dropbear` | `enable`, `_direct`, `DirectInterface`, `Interface`, `Port`, `PasswordAuth`, `RootPasswordAuth`, `GatewayPorts` |

### 6.21 Mount points

| Configuration section | Fields |
| --- | --- |
| `mounts.global` | `anon_swap`, `anon_mount`, `auto_swap`, `auto_mount`, `check_fs`, `delay_root` |
| `mounts.mount` | `enabled`, `uuid`, `label`, `device`, `target`, `fstype`, `options` |
| `mounts.swap` | `enabled`, `uuid`, `label`, `device` |

### 6.22 LEDs

| Configuration section | Fields |
| --- | --- |
| `leds.led` | `name`, `sysfs`, `trigger`, `interval`, `inverted`, `dev`, `mode`, `default`, `delayon`, `delayoff` |

## Conversions and scope

- UCI sections supply the choices for interfaces, devices, and zones. Core protocols include `static`, `dhcp`, `dhcpv6`, `ppp`, `pppoe`, and `none`. Other registered protocols can use the parameters published by `netifd`. The 24 pages cover core administration, and dedicated extension apps provide their own controls.
- Wireless bands, channel widths, and channels are edited in the device form. Encryption choices are filtered by the capabilities of `hostapd` or `wpa_supplicant`. WEP key slots, WDS flags, and ciphers are converted to wireless UCI format. For enterprise wireless certificates and private keys, the panel accepts a path or a file upload.
- Bridge port selections are written to `device` and VLAN tables to `bridge-vlan`. Legacy switches use `switch` and `switch_vlan`. The panel validates the primary VLAN, port tags, and VLAN IDs for the associated device.
- Firewall zone associations are saved in `zone` and forwarding directions in `forwarding`. `MARK_SET` and `MARK_XOR` are saved as `MARK` with the appropriate mask. The software and hardware flow offloading options map to `flow_offloading` and `flow_offloading_hw`.
- Static routes support older configurations that store `netmask` separately. Raw DNS resource records are stored in hexadecimal. HTTPS service records can be edited by priority, target, and parameters on each line. The DHCPv6 RA PIO Preferred flag maps to `dhcpv6_pd_preferred`.
- This reference covers the panel’s controls. LuCI manages its own language, theme, and table preferences, and `fw3` manages its own custom scripts. The browser samples status graphs and starts with the first new sample when device history is unavailable. Upstream helper inputs and display items are incorporated into the corresponding fields, tables, status cards, or dynamic choice lists.
