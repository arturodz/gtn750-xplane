#include "mapdata.h"

#include <algorithm>
#include <cstdlib>
#include <cstring>
#include <fstream>

#include "sevenzip.h"

#define STB_IMAGE_WRITE_IMPLEMENTATION
#define STBIW_WINDOWS_UTF8
#include "stb_image_write.h"

// Only the zlib inflater of stb_image is used (for the bundled map-context.zip).
#define STB_IMAGE_IMPLEMENTATION
#define STBI_ONLY_PNG
#define STBI_NO_STDIO
#define STBI_NO_LINEAR
#define STBI_NO_HDR
#include "stb_image.h"

namespace gtn {

namespace {

template <typename T>
T get_le(const std::string& s, size_t pos) {
    if (pos + sizeof(T) > s.size()) throw BadRequest("Truncated data");
    T v;
    std::memcpy(&v, s.data() + pos, sizeof(T));
    return v;  // all supported targets are little-endian
}

uint32_t get_be32(const std::string& s, size_t pos) {
    if (pos + 4 > s.size()) throw BadRequest("Truncated data");
    const unsigned char* p = reinterpret_cast<const unsigned char*>(s.data() + pos);
    return (uint32_t(p[0]) << 24) | (uint32_t(p[1]) << 16) | (uint32_t(p[2]) << 8) | p[3];
}

std::string tile_name(long long lat, long long lon) { return fmt("%+03lld%+04lld", lat, lon); }

void jpeg_sink(void* context, void* data, int size) { static_cast<std::string*>(context)->append(static_cast<const char*>(data), size_t(size)); }

std::string encode_jpeg(int w, int h, const std::vector<unsigned char>& rgb, int quality) {
    std::string out;
    if (!stbi_write_jpg_to_func(jpeg_sink, &out, w, h, 3, rgb.data(), quality)) throw Unavailable("JPEG encoding failed");
    return out;
}

// --- DDS decoding (BC1/BC2/BC3 and uncompressed RGB/RGBA), enough for X-Plane's orbit textures.

void rgb565(uint16_t c, unsigned char out[3]) {
    out[0] = (unsigned char)(((c >> 11) & 31) * 255 / 31);
    out[1] = (unsigned char)(((c >> 5) & 63) * 255 / 63);
    out[2] = (unsigned char)((c & 31) * 255 / 31);
}

void decode_bc_color(const unsigned char* block, unsigned char* rgb, int stride_px, int bx, int by, int w, int h, bool four_color) {
    uint16_t c0 = uint16_t(block[0] | (block[1] << 8)), c1 = uint16_t(block[2] | (block[3] << 8));
    unsigned char pal[4][3];
    rgb565(c0, pal[0]);
    rgb565(c1, pal[1]);
    for (int k = 0; k < 3; ++k) {
        if (four_color || c0 > c1) {
            pal[2][k] = (unsigned char)((2 * pal[0][k] + pal[1][k]) / 3);
            pal[3][k] = (unsigned char)((pal[0][k] + 2 * pal[1][k]) / 3);
        } else {
            pal[2][k] = (unsigned char)((pal[0][k] + pal[1][k]) / 2);
            pal[3][k] = 0;
        }
    }
    uint32_t bits = uint32_t(block[4]) | (uint32_t(block[5]) << 8) | (uint32_t(block[6]) << 16) | (uint32_t(block[7]) << 24);
    for (int y = 0; y < 4; ++y)
        for (int x = 0; x < 4; ++x) {
            int px = bx * 4 + x, py = by * 4 + y;
            int idx = (bits >> (2 * (y * 4 + x))) & 3;
            if (px >= w || py >= h) continue;
            std::memcpy(rgb + (size_t(py) * stride_px + px) * 3, pal[idx], 3);
        }
}

void decode_dds(const std::string& dds, int& w, int& h, std::vector<unsigned char>& rgb) {
    if (dds.size() < 128 || dds.compare(0, 4, "DDS ") != 0) throw Unavailable("Not a DDS file");
    h = int(get_le<uint32_t>(dds, 12));
    w = int(get_le<uint32_t>(dds, 16));
    uint32_t pf_flags = get_le<uint32_t>(dds, 80);
    std::string fourcc = dds.substr(84, 4);
    uint32_t bits = get_le<uint32_t>(dds, 88);
    uint32_t rmask = get_le<uint32_t>(dds, 92), gmask = get_le<uint32_t>(dds, 96), bmask = get_le<uint32_t>(dds, 100);
    if (w <= 0 || h <= 0 || w > 16384 || h > 16384) throw Unavailable("Unsupported DDS size");
    size_t data = 128;
    int format = 0;  // 1 BC1, 2 BC2, 3 BC3, 4 uncompressed
    if (pf_flags & 0x4) {
        if (fourcc == "DXT1") format = 1;
        else if (fourcc == "DXT2" || fourcc == "DXT3") format = 2;
        else if (fourcc == "DXT4" || fourcc == "DXT5") format = 3;
        else if (fourcc == "DX10") {
            uint32_t dxgi = get_le<uint32_t>(dds, 128);
            data += 20;
            if (dxgi == 71 || dxgi == 72) format = 1;
            else if (dxgi == 74 || dxgi == 75) format = 2;
            else if (dxgi == 77 || dxgi == 78) format = 3;
        }
    } else if ((pf_flags & 0x40) && (bits == 24 || bits == 32)) {
        format = 4;
    }
    if (!format) throw Unavailable("Unsupported DDS format");
    rgb.assign(size_t(w) * size_t(h) * 3, 0);
    if (format == 4) {
        size_t bpp = bits / 8, need = data + size_t(w) * size_t(h) * bpp;
        if (dds.size() < need) throw Unavailable("Truncated DDS");
        auto shift = [](uint32_t m) { int s = 0; while (m && !(m & 1)) { m >>= 1; ++s; } return s; };
        int rs = shift(rmask), gs = shift(gmask), bs = shift(bmask);
        const unsigned char* p = reinterpret_cast<const unsigned char*>(dds.data() + data);
        for (size_t i = 0; i < size_t(w) * size_t(h); ++i) {
            uint32_t v = 0;
            std::memcpy(&v, p + i * bpp, bpp);
            rgb[i * 3] = (unsigned char)((v & rmask) >> rs);
            rgb[i * 3 + 1] = (unsigned char)((v & gmask) >> gs);
            rgb[i * 3 + 2] = (unsigned char)((v & bmask) >> bs);
        }
        return;
    }
    int bw = (w + 3) / 4, bh = (h + 3) / 4;
    size_t block_size = format == 1 ? 8 : 16;
    if (dds.size() < data + size_t(bw) * size_t(bh) * block_size) throw Unavailable("Truncated DDS");
    const unsigned char* p = reinterpret_cast<const unsigned char*>(dds.data() + data);
    for (int by = 0; by < bh; ++by)
        for (int bx = 0; bx < bw; ++bx) {
            const unsigned char* block = p + (size_t(by) * bw + bx) * block_size;
            decode_bc_color(format == 1 ? block : block + 8, rgb.data(), w, bx, by, w, h, format != 1);
        }
}

}  // namespace

MapData::MapData(Nav& nav, fs::path context_zip) : nav_(nav), zip_path_(std::move(context_zip)) {}

void MapData::clear() {
    std::lock_guard<std::mutex> lock(mutex_);
    imagery_.clear();
    relief_.clear();
    rasters_.clear();
    elevation_.clear();
    layouts_.clear();
    water_.clear();
}

// --- bundled roads and places (map-context.zip)

void MapData::load_zip_index() {
    if (zip_loaded_) return;
    std::string z = read_file(zip_path_);
    size_t eocd = std::string::npos;
    for (size_t i = z.size() >= 22 ? z.size() - 22 : 0;; --i) {
        if (z.compare(i, 4, "PK\x05\x06") == 0) {
            eocd = i;
            break;
        }
        if (i == 0 || z.size() - i > 70000) break;
    }
    if (eocd == std::string::npos) throw Unavailable("Invalid map-context.zip");
    uint16_t entries = get_le<uint16_t>(z, eocd + 10);
    size_t pos = get_le<uint32_t>(z, eocd + 16);
    for (uint16_t e = 0; e < entries; ++e) {
        if (z.compare(pos, 4, "PK\x01\x02") != 0) throw Unavailable("Invalid map-context.zip");
        uint16_t method = get_le<uint16_t>(z, pos + 10);
        uint32_t csize = get_le<uint32_t>(z, pos + 20), usize = get_le<uint32_t>(z, pos + 24);
        uint16_t nlen = get_le<uint16_t>(z, pos + 28), xlen = get_le<uint16_t>(z, pos + 30), clen = get_le<uint16_t>(z, pos + 32);
        uint32_t local = get_le<uint32_t>(z, pos + 42);
        zip_entries_[z.substr(pos + 46, nlen)] = {local, csize, usize, method};
        pos += 46 + size_t(nlen) + xlen + clen;
    }
    zip_loaded_ = true;
}

std::string MapData::map_context(int lat, int lon) {
    std::string key = std::to_string(lat) + "_" + std::to_string(lon);
    std::lock_guard<std::mutex> lock(mutex_);
    if (auto* hit = context_.get(key)) return *hit;
    load_zip_index();
    std::string out = "{\"roads\":[],\"places\":[]}";
    auto it = zip_entries_.find(key);
    if (it != zip_entries_.end()) {
        auto [local, csize, usize, method] = it->second;
        std::ifstream in(zip_path_, std::ios::binary);
        char header[30];
        in.seekg(local);
        in.read(header, 30);
        std::string h(header, 30);
        size_t start = local + 30 + get_le<uint16_t>(h, 26) + get_le<uint16_t>(h, 28);
        std::string comp(csize, '\0');
        in.seekg(std::streamoff(start));
        in.read(&comp[0], csize);
        if (!in) throw Unavailable("Invalid map-context.zip");
        if (method == 0) {
            out = comp;
        } else if (method == 8) {
            std::string raw(usize, '\0');
            int n = stbi_zlib_decode_noheader_buffer(&raw[0], int(usize), comp.data(), int(csize));
            if (n < 0 || uint32_t(n) != usize) throw Unavailable("Invalid map-context.zip");
            out = raw;
        } else {
            throw Unavailable("Unsupported map-context.zip");
        }
    }
    context_.put(key, out);
    return out;
}

// --- orbit imagery

std::string MapData::imagery(int lat, int lon) {
    if (!(-90 <= lat && lat < 90 && -180 <= lon && lon < 180 && lat % 10 == 0 && lon % 10 == 0)) throw BadRequest("Invalid tile");
    std::string key = std::to_string(lat) + "," + std::to_string(lon);
    {
        std::lock_guard<std::mutex> lock(mutex_);
        if (auto* hit = imagery_.get(key)) return *hit;
    }
    fs::path path = nav_.install() / "Resources" / "bitmaps" / "Earth Orbit Textures" / (tile_name(lat, lon) + ".dds");
    std::error_code ec;
    if (!fs::is_regular_file(path, ec)) throw NotFound("No orbit texture");
    int w = 0, h = 0;
    std::vector<unsigned char> rgb;
    decode_dds(read_file(path), w, h, rgb);
    // As the Python bridge did with ImageMagick: -gamma 1.55, then black (1% fuzz) becomes ocean blue #214962.
    unsigned char lut[256];
    for (int i = 0; i < 256; ++i) lut[i] = (unsigned char)std::lround(255 * std::pow(i / 255.0, 1 / 1.55));
    for (size_t i = 0; i < rgb.size(); i += 3) {
        unsigned char r = lut[rgb[i]], g = lut[rgb[i + 1]], b = lut[rgb[i + 2]];
        double dist = std::sqrt((double(r) * r + double(g) * g + double(b) * b) / 3) / 255;
        if (dist <= 0.01) r = 0x21, g = 0x49, b = 0x62;
        rgb[i] = r, rgb[i + 1] = g, rgb[i + 2] = b;
    }
    std::string jpeg = encode_jpeg(w, h, rgb, 85);
    std::lock_guard<std::mutex> lock(mutex_);
    imagery_.put(key, jpeg);
    return jpeg;
}

// --- DSF elevation

std::shared_ptr<MapData::Raster> MapData::elevation_raster(int lat, int lon) {
    if (!(-90 <= lat && lat < 90 && -180 <= lon && lon < 180)) throw BadRequest("Invalid elevation tile");
    std::string key = std::to_string(lat) + "," + std::to_string(lon);
    {
        std::lock_guard<std::mutex> lock(mutex_);
        if (auto* hit = rasters_.get(key)) return *hit;
    }
    fs::path rel = u8path(tile_name(py_floor_div(lat, 10) * 10, py_floor_div(lon, 10) * 10)) / (tile_name(lat, lon) + ".dsf");
    fs::path file;
    std::error_code ec;
    for (const char* package : {"X-Plane 12 Demo Areas", "X-Plane 12 Global Scenery"}) {
        fs::path candidate = nav_.install() / "Global Scenery" / package / "Earth nav data" / rel;
        if (fs::is_regular_file(candidate, ec)) {
            file = candidate;
            break;
        }
    }
    std::shared_ptr<Raster> result;
    if (!file.empty()) {
        std::string blob = read_file(file);
        if (blob.compare(0, 2, "7z") == 0) {
            unsigned char* out = nullptr;
            size_t size = 0;
            int rc = gtn_7z_extract_first(reinterpret_cast<const unsigned char*>(blob.data()), blob.size(), &out, &size);
            if (rc != 0) throw Unavailable("Cannot decompress DSF");
            blob.assign(reinterpret_cast<char*>(out), size);
            free(out);
        }
        if (blob.compare(0, 8, "XPLNEDSF") != 0) throw BadRequest("Invalid DSF");
        struct Atom {
            std::string tag;
            size_t a, b;
        };
        auto atoms = [&](size_t start, size_t end) {
            std::vector<Atom> list;
            while (start + 8 <= end) {
                uint32_t size = get_le<uint32_t>(blob, start + 4);
                if (size < 8 || start + size > end) throw BadRequest("Invalid DSF atom");
                list.push_back({blob.substr(start, 4), start + 8, start + size});
                start += size;
            }
            return list;
        };
        if (blob.size() < 28) throw BadRequest("Invalid DSF");
        std::map<std::string, std::pair<size_t, size_t>> sections;
        for (auto& at : atoms(12, blob.size() - 16)) sections[at.tag] = {at.a, at.b};
        if (sections.count("SMED") && sections.count("NFED")) {
            std::vector<std::string> names;
            for (auto& at : atoms(sections["NFED"].first, sections["NFED"].second))
                if (at.tag == "NMED") {
                    names = split(blob.substr(at.a, at.b - at.a), '\0');
                    break;
                }
            auto it = std::find(names.begin(), names.end(), "elevation");
            if (it != names.end()) {
                int wanted = int(it - names.begin()), layer = -1;
                uint8_t version = 0, size = 0;
                uint16_t flags = 0;
                uint32_t w = 0, h = 0;
                float scale = 1, offset = 0;
                for (auto& at : atoms(sections["SMED"].first, sections["SMED"].second)) {
                    if (at.tag == "IMED") {
                        ++layer;
                        // The 20-byte raster header must lie inside this atom, not run into the next one.
                        if (at.b < at.a || at.b - at.a < 20) throw BadRequest("Unsupported elevation raster");
                        version = get_le<uint8_t>(blob, at.a);
                        size = get_le<uint8_t>(blob, at.a + 1);
                        flags = get_le<uint16_t>(blob, at.a + 2);
                        w = get_le<uint32_t>(blob, at.a + 4);
                        h = get_le<uint32_t>(blob, at.a + 8);
                        scale = get_le<float>(blob, at.a + 12);
                        offset = get_le<float>(blob, at.a + 16);
                    } else if (at.tag == "DMED" && layer == wanted) {
                        // Check the dimensions before allocating: 4097 x 4097 is the largest raster X-Plane ships.
                        if (version != 1 || size != 2 || (flags & 3) != 1 || w == 0 || h == 0 || w > 8192 || h > 8192 ||
                            at.b < at.a || at.b - at.a != size_t(w) * h * 2)
                            throw BadRequest("Unsupported elevation raster");
                        result = std::make_shared<Raster>();
                        result->heights.resize(size_t(w) * h);
                        std::memcpy(result->heights.data(), blob.data() + at.a, size_t(w) * h * 2);
                        result->w = w, result->h = h, result->flags = flags, result->scale = scale, result->offset = offset;
                        break;
                    }
                }
            }
        }
    }
    std::lock_guard<std::mutex> lock(mutex_);
    rasters_.put(key, result);
    return result;
}

json MapData::elevation_tile(int lat, int lon) {
    std::string key = std::to_string(lat) + "," + std::to_string(lon);
    {
        std::lock_guard<std::mutex> lock(mutex_);
        if (auto* hit = elevation_.get(key)) return *hit;
    }
    auto raster = elevation_raster(lat, lon);
    json grid;  // null without scenery
    if (raster) {
        // Peak terrain in metres for each south-to-north 1/64 degree cell; include shared edge samples of post-centred rasters in both cells.
        const auto& r = *raster;
        long long w = r.w, h = r.h;
        bool post = r.flags & 4;
        long long wx = post ? w - 1 : w, hy = post ? h - 1 : h;
        grid = json::array();
        for (long long y = 0; y < 64; ++y) {
            json row = json::array();
            long long y0 = y * hy / 64, y1 = std::min<long long>(h, (long long)std::ceil((y + 1) * double(hy) / 64) + (post ? 1 : 0));
            for (long long x = 0; x < 64; ++x) {
                long long left = x * wx / 64, right = std::min<long long>(w, (long long)std::ceil((x + 1) * double(wx) / 64) + (post ? 1 : 0));
                int peak = INT32_MIN;
                for (long long j = y0; j < y1; ++j)
                    for (long long i = left; i < right; ++i) peak = std::max<int>(peak, r.heights[size_t(j * w + i)]);
                if (peak == INT32_MIN || peak == -32768)
                    row.push_back(nullptr);
                else
                    row.push_back((long long)py_round(double(peak) * double(r.scale) + double(r.offset)));
            }
            grid.push_back(row);
        }
    }
    std::lock_guard<std::mutex> lock(mutex_);
    elevation_.put(key, grid);
    return grid;
}

std::string MapData::shaded_relief(int lat, int lon) {
    std::string key = std::to_string(lat) + "," + std::to_string(lon);
    {
        std::lock_guard<std::mutex> lock(mutex_);
        if (auto* hit = relief_.get(key)) return *hit;
    }
    auto raster = elevation_raster(lat, lon);
    if (!raster) throw NotFound("Scenery unavailable");
    const auto& r = *raster;
    int w = int(r.w), h = int(r.h);
    // Hill shading as the Python bridge asked ImageMagick for: flip to north-up, then 0.5 + k * (SE - NW) height
    // difference, normalized against the horizontal sample spacing, mapped from #223a30 to #9bad7f.
    double spacing = 111120.0 / h;
    double k = double(r.scale) * 0.24 / spacing;
    auto at = [&](int x, int y) {  // y counts from the north edge; clamp like ImageMagick's edge virtual pixels
        x = std::clamp(x, 0, w - 1);
        y = std::clamp(y, 0, h - 1);
        return double(r.heights[size_t(h - 1 - y) * w + x]);
    };
    const double lo[3] = {0x22, 0x3a, 0x30}, hi[3] = {0x9b, 0xad, 0x7f};
    std::vector<unsigned char> rgb(size_t(w) * h * 3);
    for (int y = 0; y < h; ++y)
        for (int x = 0; x < w; ++x) {
            double v = std::clamp(0.5 + k * (at(x + 1, y + 1) - at(x - 1, y - 1)), 0.0, 1.0);
            for (int c = 0; c < 3; ++c) rgb[(size_t(y) * w + x) * 3 + c] = (unsigned char)std::lround(lo[c] + (hi[c] - lo[c]) * v);
        }
    std::string jpeg = encode_jpeg(w, h, rgb, 90);
    std::lock_guard<std::mutex> lock(mutex_);
    relief_.put(key, jpeg);
    return jpeg;
}

// --- airport diagram

json MapData::airport_layout(const std::string& code) {
    {
        std::lock_guard<std::mutex> lock(mutex_);
        if (auto* hit = layouts_.get(code)) return *hit;
    }
    auto airport = nav_.airport(code);
    if (!airport || airport->aptOffset < 0) throw NotFound(code);
    fs::path path = nav_.install() / "Global Scenery" / "Global Airports" / "Earth nav data" / "apt.dat";
    std::ifstream in(path, std::ios::binary);
    if (!in) throw Unavailable("apt.dat unavailable");
    in.seekg(airport->aptOffset);
    std::string line;
    std::getline(in, line);
    json pavements = json::array(), runways = json::array();
    std::vector<std::tuple<std::string, std::string, std::string>> taxiways;
    std::map<std::string, json> nodes;
    json* polygon = nullptr;
    json ring = json::array();
    auto floats = [](const std::vector<std::string>& f, size_t a, size_t b) {
        json out = json::array();
        for (size_t i = a; i < b && i < f.size(); ++i) out.push_back(to_float(f[i]));
        return out;
    };
    while (std::getline(in, line)) {
        auto fields = split_ws(line);
        if (fields.empty()) continue;
        const std::string& kind = fields[0];
        if (kind == "1" || kind == "16" || kind == "17" || kind == "99") break;
        try {
            if (kind == "110") {
                pavements.push_back(json::array());
                polygon = &pavements.back();
                ring = json::array();
            } else if (polygon && (kind == "111" || kind == "112" || kind == "113" || kind == "114")) {
                ring.push_back(floats(fields, 1, (kind == "112" || kind == "114") ? 5 : 3));
                if (kind == "113" || kind == "114") {
                    polygon->push_back(ring);
                    ring = json::array();
                }
            } else {
                polygon = nullptr;
                if (kind == "100" && fields.size() >= 20) {
                    runways.push_back(json::array({to_float(fields[1]), fields[8], to_float(fields[9]), to_float(fields[10]), fields[17],
                                                   to_float(fields[18]), to_float(fields[19])}));
                } else if (kind == "1201" && fields.size() >= 5) {
                    nodes[fields[4]] = floats(fields, 1, 3);
                } else if (kind == "1202" && fields.size() >= 5 && starts_with(fields[4], "taxiway")) {
                    taxiways.emplace_back(fields[1], fields[2], join(fields, " ", 5));
                }
            }
        } catch (const BadRequest&) {
        }
    }
    json taxi = json::array();
    for (auto& [a, b, name] : taxiways)
        if (nodes.count(a) && nodes.count(b)) taxi.push_back(json::array({nodes[a], nodes[b], name}));
    json out{{"pavements", pavements}, {"runways", runways}, {"taxiways", taxi}};
    std::lock_guard<std::mutex> lock(mutex_);
    layouts_.put(code, out);
    return out;
}

// --- water polygons (X-Plane's map data shapefiles)

json MapData::water(int lat, int lon) {
    if (!(-90 <= lat && lat < 90 && -180 <= lon && lon < 180)) throw BadRequest("Invalid tile");
    std::string key = std::to_string(lat) + "," + std::to_string(lon);
    {
        std::lock_guard<std::mutex> lock(mutex_);
        if (auto* hit = water_.get(key)) return *hit;
    }
    std::string bucket = tile_name(py_floor_div(lat, 10) * 10, py_floor_div(lon, 10) * 10);
    fs::path file = nav_.install() / "Resources" / "map data" / "water" / bucket / (tile_name(lat, lon) + ".shp");
    json polygons = json::array();
    std::error_code ec;
    if (fs::is_regular_file(file, ec)) {
        std::string data = read_file(file);
        size_t pos = 100;
        while (pos < data.size()) {
            size_t size = size_t(get_be32(data, pos + 4)) * 2;
            size_t start = pos + 8;
            pos = start + size;
            if (get_le<uint32_t>(data, start) != 5) continue;
            uint32_t count = get_le<uint32_t>(data, start + 36), n = get_le<uint32_t>(data, start + 40);
            std::vector<uint32_t> offsets;
            for (uint32_t i = 0; i < count; ++i) offsets.push_back(get_le<uint32_t>(data, start + 44 + 4 * size_t(i)));
            offsets.push_back(n);
            size_t pts = start + 44 + 4 * size_t(count);
            if (pos > data.size() || (pos - pts) % 16 || (pos - pts) / 16 < n) throw BadRequest("Invalid shapefile");
            json polygon = json::array();
            for (size_t p = 0; p + 1 < offsets.size(); ++p) {
                json part = json::array();
                for (uint32_t i = offsets[p]; i < offsets[p + 1] && i < n; ++i) {
                    double x = get_le<double>(data, pts + 16 * size_t(i)), y = get_le<double>(data, pts + 16 * size_t(i) + 8);
                    part.push_back(json::array({py_round(x, 5), py_round(y, 5)}));
                }
                polygon.push_back(part);
            }
            polygons.push_back(polygon);
        }
    }
    std::lock_guard<std::mutex> lock(mutex_);
    water_.put(key, polygons);
    return polygons;
}

// --- along-route distance

namespace {
struct RoutePoint {
    std::string ident;
    std::optional<std::pair<double, double>> coord;
    std::string leg;
};

json remaining_distance(const json& live, const std::vector<RoutePoint>& points, long long index, const std::string& destination) {
    if (!(0 <= index && index < (long long)points.size() && points[size_t(index)].ident == live.value("gpsFix", "") && !destination.empty()))
        return nullptr;
    if (!live.contains("distance") || !live["distance"].is_number()) return nullptr;
    double distance = live["distance"].get<double>();
    if (!std::isfinite(distance) || distance < 0) return nullptr;
    for (size_t i = size_t(index); i < points.size(); ++i) {
        auto& p = points[i];
        if (p.ident.empty() || !(p.leg == "IF" || p.leg == "TF" || p.leg == "DF" || p.leg == "CF")) return nullptr;
        if (i > size_t(index)) {
            auto& prev = points[i - 1].coord;
            if (!prev || !p.coord) return nullptr;
            distance += nm_distance(prev->first, prev->second, p.coord->first, p.coord->second);
        }
        if (i == points.size() - 1 && p.ident == destination) return distance;
    }
    return nullptr;
}
}  // namespace

// Distance along the flight plan to the destination: the missed approach point of the loaded approach, else the airport.
// info: fms::sync()'s transition lines (0 transition, 1 active approach leg, 3 airport, 4 approach, 5 active en route
// row, 6... en route rows).
json destination_distance(Nav& nav, const json& live, const std::vector<std::string>& info) {
    const std::string fix = live.value("gpsFix", ""), airport = live.value("airport", ""), approach = live.value("procedure", "");
    if (fix.empty() || airport.empty()) return nullptr;
    std::vector<RoutePoint> points;  // the approach, up to its missed approach point
    if (!approach.empty()) {
        json p = nav.procedure(airport, approach);
        json all = p["transitions"].contains(live.value("transition", "")) ? p["transitions"][live.value("transition", "")] : json::array();
        json common = p["common"];
        if (!all.empty() && !common.empty() && all.back()["fix"] == common[0]["fix"] && common[0]["type"] == "IF") common.erase(0);
        for (auto& l : common) all.push_back(l);
        bool map = false;
        for (auto& leg : all) {
            std::string id = leg["fix"].get<std::string>();
            RoutePoint rp{id, std::nullopt, leg["type"].get<std::string>()};
            if (p["coords"].contains(id)) rp.coord = std::make_pair(p["coords"][id][0].get<double>(), p["coords"][id][1].get<double>());
            points.push_back(rp);
            if ((map = leg["role"] == "M")) break;
        }
        if (!map) return nullptr;
        long long leg = live.value("legIndex", -1LL);
        if (0 <= leg && leg < (long long)points.size() && points[size_t(leg)].ident == fix) return remaining_distance(live, points, leg, points.back().ident);
    }
    // En route: the rest of the en route legs (with any departure and arrival), then the approach, in straight lines.
    if (info.size() <= 6 || !live.contains("distance") || !live["distance"].is_number()) return nullptr;
    double distance = live["distance"].get<double>();
    long long active = to_int(info[5]);
    if (!std::isfinite(distance) || distance < 0 || active < 0 || active >= (long long)info.size() - 6) return nullptr;
    std::optional<std::pair<double, double>> at;
    std::string last;
    auto fly = [&](const std::pair<double, double>& to) {
        if (at) distance += nm_distance(at->first, at->second, to.first, to.second);
        at = to;
    };
    for (size_t i = size_t(active) + 6; i < info.size(); ++i) {
        auto& line = info[i];
        size_t b = line.rfind(' ');
        size_t a = b == std::string::npos || b == 0 ? std::string::npos : line.rfind(' ', b - 1);
        if (a == std::string::npos) throw BadRequest("Invalid route row");
        std::string id = line.substr(0, a);
        auto coord = std::make_pair(to_float(line.substr(a + 1, b - a - 1)), to_float(line.substr(b + 1)));
        if (i == size_t(active) + 6) {
            if (id != fix) return nullptr;
        } else if ((coord.first == 0 && coord.second == 0) || (!approach.empty() && i + 1 == info.size() && id == airport)) {
            continue;  // a heading or altitude leg has no position; the approach takes the place of the airport
        }
        fly(coord);
        last = id;
    }
    if (approach.empty()) {
        if (last == airport) return distance;
        auto field = nav.airport(airport);
        if (!field || !field->datum_lat || !field->datum_lon) return nullptr;
        fly({*field->datum_lat, *field->datum_lon});
        return distance;
    }
    if (!points.back().coord) return nullptr;
    for (auto& p : points)
        if (p.coord) fly(*p.coord);
    return distance;
}

}  // namespace gtn
