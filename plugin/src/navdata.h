// Navigation data read from the installed X-Plane: airports, CIFP procedures, fixes, navaids, airways,
// and the flight plan edits the panel makes. Ported from navdata.py and navigation.py.
#pragma once

#include <array>
#include <memory>
#include <mutex>
#include <set>
#include <tuple>
#include <unordered_map>

#include "common.h"

namespace gtn {

struct Airport {
    std::string name;
    json frequencies = json::array();
    long long aptOffset = -1;  // byte offset of the airport header in apt.dat; -1 for CIFP-only entries
    std::string aptType;
    std::optional<long long> elevation;
    std::optional<double> datum_lat, datum_lon;
    std::vector<std::array<double, 4>> runwayEnds;
    json runways = json::array();
    std::vector<std::pair<std::string, std::string>> extra;  // city, state, country in file order
    json to_json(bool withOffset = false) const;
};

struct NavPoint {
    std::string ident;
    int kind;  // 1 airport, 2 NDB, 3 VOR, 11 fix
    double lat, lon;
    std::string name;
};

// An insertion-ordered string map, matching Python dict semantics for FMS header fields.
class FieldMap {
public:
    std::vector<std::pair<std::string, std::string>> items;
    const std::string* get(const std::string& k) const;
    bool has(const std::string& k) const { return get(k) != nullptr; }
    std::string value(const std::string& k, const std::string& fallback = "") const;
    void set(const std::string& k, const std::string& v);
    void pop(const std::string& k);
};

using AwyKey = std::tuple<std::string, std::string, std::string>;  // ident, region, kind

class Nav {
public:
    explicit Nav(fs::path install);
    const fs::path& install() const { return install_; }

    // Drop cached data when a new navigation cycle has been installed (server.reload_navdata).
    bool reload_if_changed();  // true when caches were dropped
    void clear();

    fs::path directory();  // navdata.directory
    using AirportIndex = std::vector<std::pair<std::string, std::shared_ptr<Airport>>>;
    const AirportIndex& airports();
    std::shared_ptr<Airport> airport(const std::string& ident);

    json procedure(const std::string& airport, const std::optional<std::string>& approach);
    json airport_list(const std::string& query);

    const std::vector<NavPoint>& points();
    json lookup(const std::string& query, int kind, double lat, double lon, bool nearest, bool info);
    json terminal(const std::string& airport, const std::string& family);
    json airway_choices(const json& row, const std::string& name);
    std::string make_edit(const std::string& raw, const json& msg);

    // One map tile of airports (fixes=false) or navaids and fixes, copied under the lock: a reload on
    // another thread may clear the tiles as soon as the lock is released.
    json tile(bool fixes, int lat, int lon);

private:
    const std::map<std::pair<int, int>, json>& airport_tiles();
    const std::map<std::pair<int, int>, json>& navigation_tiles();
    using FixIndex = std::map<std::pair<std::string, std::string>, std::vector<std::tuple<std::string, double, double>>>;
    using NavaidIndex = std::map<std::pair<std::string, std::string>, std::vector<std::pair<double, double>>>;
    using Coords = json;  // ordered {ident: [lat, lon]}

    void load_airports();
    void load_fix_index();
    Coords resolve(const std::string& airport, const std::vector<json*>& legs, const json& runways);
    json airport_summary(const std::string& ident);
    void load_airways();
    std::map<AwyKey, std::set<AwyKey>> airway_graph(const std::string& name);
    json airway_paths(const json& row, const std::string& name, std::vector<std::pair<std::string, std::vector<AwyKey>>>* paths);
    std::string cycle_name();

    fs::path install_;
    std::recursive_mutex mutex_;
    std::optional<long long> cycle_stamp_;

    bool airports_loaded_ = false;
    AirportIndex airports_;
    std::unordered_map<std::string, size_t> airport_pos_;

    bool fixes_loaded_ = false;
    FixIndex fixes_;
    NavaidIndex navaids_;

    bool points_loaded_ = false;
    std::vector<NavPoint> points_;
    std::map<std::tuple<std::string, int, double, double>, long long> frequencies_;

    std::map<std::string, json> procedures_;  // key airport \t approach
    std::map<std::string, json> terminals_;
    std::map<std::string, json> summaries_;

    bool airways_loaded_ = false;
    std::map<std::string, std::map<AwyKey, std::set<AwyKey>>> airways_;
    std::vector<AwyKey> awy_point_order_;
    std::map<AwyKey, std::vector<std::pair<double, double>>> awy_points_;

    bool apt_tiles_loaded_ = false, nav_tiles_loaded_ = false;
    std::map<std::pair<int, int>, json> apt_tiles_, nav_tiles_;
};

// Pure helpers shared with the map code and the tests.
double nm_distance(double a, double b, double c, double d);  // navigation.distance
double degrees_arinc(const std::string& value);                // navdata.degrees
json parse_leg(const std::vector<std::string>& f);             // navdata.parse_leg
json read_runways(const std::vector<std::string>& lines);      // navdata.read_runways

struct RouteState {
    std::string raw;
    json state;
};
RouteState route_state(const std::string& snapshot);  // navigation.route_state

}  // namespace gtn
