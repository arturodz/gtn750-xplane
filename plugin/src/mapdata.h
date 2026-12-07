// Moving-map layers served from the installed X-Plane: orbit imagery, shaded relief, terrain peaks,
// water polygons, airport diagrams, plus the bundled roads/places context. Ported from mapdata.py.
#pragma once

#include <list>
#include <mutex>

#include "navdata.h"

namespace gtn {

class MapData {
public:
    MapData(Nav& nav, fs::path context_zip);

    std::string map_context(int lat, int lon);            // JSON bytes
    std::string imagery(int lat, int lon);                // JPEG bytes
    std::string shaded_relief(int lat, int lon);          // JPEG bytes
    json elevation_tile(int lat, int lon);                // 64x64 peaks or null
    json airport_layout(const std::string& code);
    json water(int lat, int lon);
    void clear();

private:
    struct Raster {
        std::vector<int16_t> heights;
        uint32_t w = 0, h = 0;
        uint16_t flags = 0;
        float scale = 1, offset = 0;
    };
    std::shared_ptr<Raster> elevation_raster(int lat, int lon);
    void load_zip_index();

    Nav& nav_;
    fs::path zip_path_;
    std::mutex mutex_;
    bool zip_loaded_ = false;
    std::map<std::string, std::tuple<uint32_t, uint32_t, uint32_t, uint16_t>> zip_entries_;  // name -> local offset, comp size, size, method

    // Small LRU-ish caches, like the Python lru_cache sizes.
    template <typename V>
    struct Cache {
        size_t limit;
        std::list<std::pair<std::string, V>> items;
        V* get(const std::string& k) {
            for (auto it = items.begin(); it != items.end(); ++it)
                if (it->first == k) {
                    items.splice(items.begin(), items, it);
                    return &items.front().second;
                }
            return nullptr;
        }
        void put(const std::string& k, V v) {
            items.emplace_front(k, std::move(v));
            while (items.size() > limit) items.pop_back();
        }
        void clear() { items.clear(); }
    };
    Cache<std::string> context_{16}, imagery_{12}, relief_{16};
    Cache<std::shared_ptr<Raster>> rasters_{2};
    Cache<json> elevation_{48}, layouts_{24}, water_{48};
};

// Remaining GPS distance to the missed approach point or destination airport (mapdata.destination_distance).
json destination_distance(Nav& nav, const json& live, const std::vector<std::string>& info);

}  // namespace gtn
