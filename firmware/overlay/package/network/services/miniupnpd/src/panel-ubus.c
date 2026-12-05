/* SPDX-License-Identifier: BSD-3-Clause */
/* Run management operations on the same thread that owns the port mappings. */
#include <libubus.h>
#include <string.h>
#include <sys/select.h>
#include <sys/socket.h>
#include <time.h>
#include "upnpredirect.h"
#include "upnputils.h"

static struct ubus_context *bus;
static bool disconnected;
static time_t retry_at;

enum { PROTO, EXTERNAL, ADDRESS, INTERNAL, REMOTE, FIELD_COUNT };
static const struct blobmsg_policy mapping[FIELD_COUNT] = {
	[PROTO] = { .name = "proto", .type = BLOBMSG_TYPE_STRING },
	[EXTERNAL] = { .name = "extport", .type = BLOBMSG_TYPE_INT32 },
	[ADDRESS] = { .name = "intaddr", .type = BLOBMSG_TYPE_STRING },
	[INTERNAL] = { .name = "intport", .type = BLOBMSG_TYPE_INT32 },
	[REMOTE] = { .name = "remote", .type = BLOBMSG_TYPE_STRING },
};

static int list_mappings(struct ubus_context *ctx, struct ubus_object *obj,
                         struct ubus_request_data *req, const char *method, struct blob_attr *msg)
{
	struct blob_buf reply = {};
	unsigned short external, internal;
	unsigned int expires;
	char proto[8], address[64], remote[64], description[256];
	void *array, *row;
	int i, result;
	(void)obj; (void)method; (void)msg;

	blob_buf_init(&reply, 0);
	array = blobmsg_open_array(&reply, "rules");
	for (i = 0; !upnp_get_redirection_infos_by_index(i, &external, proto, &internal,
	     address, sizeof(address), description, sizeof(description), remote, sizeof(remote), &expires); i++) {
		row = blobmsg_open_table(&reply, NULL);
		blobmsg_add_string(&reply, "proto", proto);
		blobmsg_add_u32(&reply, "extport", external);
		blobmsg_add_string(&reply, "intaddr", address);
		blobmsg_add_u32(&reply, "intport", internal);
		blobmsg_add_string(&reply, "remote", remote);
		blobmsg_add_string(&reply, "description", description);
		blobmsg_add_u32(&reply, "expires", expires);
		blobmsg_close_table(&reply, row);
	}
	blobmsg_close_array(&reply, array);
	result = ubus_send_reply(ctx, req, reply.head);
	blob_buf_free(&reply);
	return result;
}

static int remove_mapping(struct ubus_context *ctx, struct ubus_object *obj,
                          struct ubus_request_data *req, const char *method, struct blob_attr *msg)
{
	struct blob_attr *attrs[FIELD_COUNT];
	const char *proto;
	uint32_t external, internal;
	unsigned short actual;
	unsigned int expires;
	char address[64], remote[64], description[256];
	int i;
	(void)ctx; (void)obj; (void)req; (void)method;

	if (!msg) return UBUS_STATUS_INVALID_ARGUMENT;
	blobmsg_parse(mapping, FIELD_COUNT, attrs, blob_data(msg), blob_len(msg));
	for (i = 0; i < FIELD_COUNT; i++)
		if (!attrs[i]) return UBUS_STATUS_INVALID_ARGUMENT;
	proto = blobmsg_get_string(attrs[PROTO]);
	external = blobmsg_get_u32(attrs[EXTERNAL]);
	internal = blobmsg_get_u32(attrs[INTERNAL]);
	if ((strcmp(proto, "TCP") && strcmp(proto, "UDP") && strcmp(proto, "UDPLITE")) ||
	    external == 0 || external > 65535 || internal == 0 || internal > 65535)
		return UBUS_STATUS_INVALID_ARGUMENT;
	if (upnp_get_redirection_infos(external, proto, &actual, address, sizeof(address),
	    description, sizeof(description), remote, sizeof(remote), &expires) < 0 ||
	    actual != internal || strcmp(address, blobmsg_get_string(attrs[ADDRESS])) ||
	    strcmp(remote, blobmsg_get_string(attrs[REMOTE])))
		return UBUS_STATUS_NOT_FOUND;
	return upnp_delete_redirection(external, proto) < 0 ? UBUS_STATUS_UNKNOWN_ERROR : UBUS_STATUS_OK;
}

static const struct ubus_method methods[] = {
	UBUS_METHOD_NOARG("list", list_mappings),
	UBUS_METHOD("remove", remove_mapping, mapping),
};
static struct ubus_object_type object_type = UBUS_OBJECT_TYPE("miniupnpd", methods);
static struct ubus_object object = {
	.name = "miniupnpd", .type = &object_type, .methods = methods, .n_methods = ARRAY_SIZE(methods),
};

static void lost(struct ubus_context *ctx)
{
	(void)ctx;
	disconnected = true;
}

void panel_bus_close(void)
{
	if (bus) ubus_free(bus);
	bus = NULL;
	object.id = 0;
	object_type.id = 0;
	disconnected = false;
}

void panel_bus_prepare(fd_set *fds, int *max_fd, struct timeval *timeout)
{
	time_t now = upnp_time();
	if (disconnected) panel_bus_close();
	if (!bus && now >= retry_at) {
		retry_at = now + 3;
		bus = ubus_connect(NULL);
		if (bus) {
			bus->connection_lost = lost;
			if (bus->sock.fd >= FD_SETSIZE || ubus_add_object(bus, &object))
				panel_bus_close();
		}
	}
	if (bus) {
		FD_SET(bus->sock.fd, fds);
		if (bus->sock.fd > *max_fd) *max_fd = bus->sock.fd;
	} else if (timeout->tv_sec > 3) {
		timeout->tv_sec = 3;
		timeout->tv_usec = 0;
	}
}

void panel_bus_dispatch(fd_set *fds)
{
	if (bus && FD_ISSET(bus->sock.fd, fds)) ubus_handle_event(bus);
}
