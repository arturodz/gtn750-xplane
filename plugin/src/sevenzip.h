#pragma once
#include <stddef.h>

#ifdef __cplusplus
extern "C" {
#endif

/* Returns 0 on success; *out is malloc'ed and must be freed by the caller. */
int gtn_7z_extract_first(const unsigned char *data, size_t size, unsigned char **out, size_t *out_size);

#ifdef __cplusplus
}
#endif
