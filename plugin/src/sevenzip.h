#pragma once
#include <stddef.h>

#ifdef __cplusplus
extern "C" {
#endif

/* Builds the CRC table. Call once before any thread extracts (the table is not built under a lock). */
void gtn_7z_init(void);

/* Largest solid block or file extracted, so a malformed or huge archive cannot exhaust memory. */
#define GTN_7Z_MAX_UNPACK ((unsigned long long)512 * 1024 * 1024)

/* Returns 0 on success; *out is malloc'ed and must be freed by the caller. */
int gtn_7z_extract_first(const unsigned char *data, size_t size, unsigned char **out, size_t *out_size);

#ifdef __cplusplus
}
#endif
