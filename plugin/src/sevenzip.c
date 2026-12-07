/* Extract the first file of a 7z archive held in memory (X-Plane 12 ships its DSF scenery 7z-compressed).
   Uses the public-domain 7z decoder from the 7-Zip LZMA SDK in third_party/lzma. */
#include <stdlib.h>
#include <string.h>

#include "7z.h"
#include "7zAlloc.h"
#include "7zCrc.h"

#include "sevenzip.h"

typedef struct {
    ISeekInStream vt;
    const unsigned char *data;
    size_t size;
    size_t pos;
} MemInStream;

static SRes mem_read(ISeekInStreamPtr pp, void *buf, size_t *size) {
    MemInStream *p = (MemInStream *)(void *)pp;
    size_t left = p->size - p->pos;
    if (*size > left) *size = left;
    memcpy(buf, p->data + p->pos, *size);
    p->pos += *size;
    return SZ_OK;
}

static SRes mem_seek(ISeekInStreamPtr pp, Int64 *pos, ESzSeek origin) {
    MemInStream *p = (MemInStream *)(void *)pp;
    Int64 base = origin == SZ_SEEK_SET ? 0 : origin == SZ_SEEK_CUR ? (Int64)p->pos : (Int64)p->size;
    Int64 target = base + *pos;
    if (target < 0 || target > (Int64)p->size) return SZ_ERROR_PARAM;
    p->pos = (size_t)target;
    *pos = target;
    return SZ_OK;
}

void gtn_7z_init(void) { CrcGenerateTable(); }

int gtn_7z_extract_first(const unsigned char *data, size_t size, unsigned char **out, size_t *out_size) {
    static const ISzAlloc alloc = {SzAlloc, SzFree};
    static const ISzAlloc alloc_temp = {SzAllocTemp, SzFreeTemp};
    MemInStream stream;
    CLookToRead2 look;
    CSzArEx db;
    SRes res;
    UInt32 block = 0xFFFFFFFF;
    Byte *buffer = NULL;
    size_t buffer_size = 0, offset = 0, processed = 0;
    UInt32 i;
    int found = 0;

    *out = NULL;
    *out_size = 0;
    stream.vt.Read = mem_read;
    stream.vt.Seek = mem_seek;
    stream.data = data;
    stream.size = size;
    stream.pos = 0;

    LookToRead2_CreateVTable(&look, False);
    look.buf = (Byte *)ISzAlloc_Alloc(&alloc, 1 << 16);
    if (!look.buf) return SZ_ERROR_MEM;
    look.bufSize = 1 << 16;
    look.realStream = &stream.vt;
    LookToRead2_INIT(&look);

    SzArEx_Init(&db);
    res = SzArEx_Open(&db, &look.vt, &alloc, &alloc_temp);
    for (i = 0; res == SZ_OK && i < db.NumFiles && !found; i++) {
        if (SzArEx_IsDir(&db, i)) continue;
        {
            /* SzArEx_Extract allocates the whole solid block the file is in: check sizes first. */
            UInt32 folder = db.FileToFolder[i];
            if (SzArEx_GetFileSize(&db, i) > GTN_7Z_MAX_UNPACK ||
                (folder != (UInt32)-1 && SzAr_GetFolderUnpackSize(&db.db, folder) > GTN_7Z_MAX_UNPACK)) {
                res = SZ_ERROR_MEM;
                break;
            }
        }
        res = SzArEx_Extract(&db, &look.vt, i, &block, &buffer, &buffer_size, &offset, &processed, &alloc, &alloc_temp);
        if (res == SZ_OK) {
            *out = (unsigned char *)malloc(processed ? processed : 1);
            if (!*out) {
                res = SZ_ERROR_MEM;
                break;
            }
            memcpy(*out, buffer + offset, processed);
            *out_size = processed;
            found = 1;
        }
    }
    ISzAlloc_Free(&alloc, buffer);
    SzArEx_Free(&db, &alloc);
    ISzAlloc_Free(&alloc, look.buf);
    if (res == SZ_OK && !found) res = SZ_ERROR_ARCHIVE;
    return res;
}
